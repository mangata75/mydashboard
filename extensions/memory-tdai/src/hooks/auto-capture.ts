/**
 * auto-capture hook (v3): records conversation messages locally (L0),
 * then notifies the MemoryPipelineManager for L1/L2/L3 scheduling.
 *
 * Key design decisions:
 * - Always write L0 locally via l0-recorder.
 * - When VectorStore + EmbeddingService are available, also write L0 vector index.
 * - Notify MemoryPipelineManager for L1/L2/L3 trigger evaluation.
 * - L1 Runner reads from VectorStore DB (primary) or L0 JSONL files (fallback).
 * - Extraction is NOT triggered here. The pipeline manager decides when.
 */

import crypto from "node:crypto";
import type { MemoryTdaiConfig } from "../config.js";
import { CheckpointManager } from "../utils/checkpoint.js";
import type { MemoryPipelineManager } from "../utils/pipeline-manager.js";
import { recordConversation } from "../conversation/l0-recorder.js";
import type { ConversationMessage } from "../conversation/l0-recorder.js";
import type { VectorStore, L0VectorRecord } from "../store/vector-store.js";
import type { EmbeddingService } from "../store/embedding.js";
import { shouldWriteToWAL, updateSessionState, appendToWorkingBuffer } from "../utils/wal-utils.js";
import { isPollutedReply } from "../utils/sanitize.js";

const TAG = "[memory-tdai] [capture]";

interface Logger {
  debug?: (message: string) => void;
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

export interface AutoCaptureResult {
  /** Whether the scheduler was notified (conversation count incremented) */
  schedulerNotified: boolean;
  /** Number of messages recorded to L0 */
  l0RecordedCount: number;
  /** Number of L0 message vectors written */
  l0VectorsWritten: number;
  /** Number of Q-A pair vectors written */
  qaPairsWritten: number;
  /** Filtered messages for L1 immediate use */
  filteredMessages: ConversationMessage[];
}

/**
 * Generate a unique L0 record ID for vector indexing.
 * Includes an index to distinguish multiple messages within the same round.
 */
function generateL0RecordId(sessionKey: string, index: number): string {
  return `l0_${sessionKey}_${Date.now()}_${index}_${crypto.randomBytes(3).toString("hex")}`;
}

// ============================
// Q-A 延迟配对缓存 (2026-04-08 新增)
// ============================
interface PendingUserMsg {
  content: string;
  timestamp: number;
  recordId: string;
  timeoutAt: number;
  /** 会话 ID；超时后台落库时使用（定时器里拿不到当次调用的 sessionId） */
  sessionId?: string;
  /** 累计的 AI 回复内容（多段 assistant 消息合并） */
  pendingAnswer?: string;
  /** 最后一条 assistant 消息的时间戳，用于 qa_id */
  lastAssistantTimestamp?: number;
}

// session级别的pending缓存，用于延迟配对
const pendingUserMsgCache = new Map<string, PendingUserMsg>();

function getPendingUserMsg(sessionKey: string): PendingUserMsg | undefined {
  return pendingUserMsgCache.get(sessionKey);
}

function setPendingUserMsg(sessionKey: string, pending: PendingUserMsg): void {
  pendingUserMsgCache.set(sessionKey, pending);
}

function clearPendingUserMsg(sessionKey: string): void {
  pendingUserMsgCache.delete(sessionKey);
}

// 严格确认态判断（QA 过滤 v1，2026-08-31）：
// 只拦纯确认短词（严格词表 + answer<10 字），不拦带实质内容的确认
// （如"收到 ✓ API 通道正常工作"这类长确认）。命中 → status='ack'（确认态，
// 不进检索注入，标记保留可回溯，零删除）。这些对话的总结仍由 L1 从 L0 独立提炼。
// 确认态判断（QA 过滤 v1.2，2026-08-31）：
// 两类对话标 status='ack'（确认态，不进检索注入，标记保留可回溯，零删除）：
//   1) 纯确认（<10 字命中确认词表）："好的/收到/嗯/OK/明白/知道了/没问题"
//   2) 任务完成确认（<15 字 + 命中完成标志）："已推送 ✅/已修复 ✓/已完成/搞定/推送成功"
// 判断标准：短（无实质附加信息）+ 命中词表/标志 → ack；带实质内容的长回复 → active。
// 这些对话的总结仍由 L1 从 L0 独立提炼。
const STRICT_ACK_WORDS = new Set([
  "好的", "收到", "嗯", "嗯嗯", "OK", "ok", "Ok", "明白", "知道了",
  "了解", "可以", "行", "好", "没问题", "谢谢", "感谢", "好滴", "好嘞",
]);
// 任务完成确认标志（✅/✓/✔/已X/完成/成功/搞定/推送 等）
const TASK_DONE_MARKERS = [
  "✅", "✓", "✔", "已推送", "推送成功", "已修复", "已完成", "完成", "已发送",
  "已提交", "已上传", "已处理", "已执行", "已保存", "搞定", "成功", "好了",
];

function isAckReply(answer: string | undefined | null): boolean {
  const t = (answer ?? "").trim();
  if (!t) return false;
  const cleaned = t.replace(/[!！。.\s]+$/g, "");

  // 模式1：纯确认（<10 字命中确认词表）
  if (t.length < 10 && STRICT_ACK_WORDS.has(cleaned)) return true;

  // 模式2：任务完成确认（<15 字 + 命中完成标志，无实质附加信息）
  if (t.length < 15 && TASK_DONE_MARKERS.some((m) => t.includes(m))) return true;

  return false;
}

// 确认态/污染态合并判断（QA 过滤 v1.3，2026-09-01）：
// 命中确认态（isAckReply）或模型退化乱码（isPollutedReply）→ status='ack'
// （不进检索注入，保留可回溯，零删除）。污染检测防 8/31 乱码被捕获进记忆。
function isAckOrPolluted(
  q: string | undefined | null,
  a: string | undefined | null,
): boolean {
  if (isAckReply(q) || isAckReply(a)) return true;
  if (isPollutedReply(q) || isPollutedReply(a)) return true;
  return false;
}

/**
 * 将累计的 AI 回复写入 QA 对。
 * 由 assistant 消息积累逻辑或新 user 消息到达时调用。
 */
async function writeQaPair(
  pending: PendingUserMsg,
  accumulatedAnswer: string,
  lastTs: number,
  sessionKey: string,
  sessionId: string | undefined,
  vectorStore: VectorStore | undefined,
  embeddingService: EmbeddingService | undefined,
  logger: Logger | undefined,
  status = "active",
): Promise<boolean> {
  if (!vectorStore) return false;
  try {
    const qaId = `qa_${sessionKey}_${pending.timestamp}_${lastTs}`;
    const combinedText = `Q: ${pending.content}\nA: ${accumulatedAnswer}`;

    logger?.debug?.(
      `${TAG} [QA-vec-index] Writing accumulated Q-A: q="${pending.content.slice(0, 40)}..." a_len=${accumulatedAnswer.length}`,
    );

    // embedding 失败（例如 429 配额）时降级为 meta-only：
    // 宁可没有向量，也不能让 QA 整条丢失（L1 仍能从 L0 提炼，QA 检索后续可补向量）。
    let qaEmbedding: Float32Array | undefined;
    if (embeddingService) {
      try {
        qaEmbedding = await embeddingService.embed(combinedText.slice(0, 800));
      } catch (err) {
        logger?.warn?.(
          `${TAG} [QA-vec-index] embedding failed, fallback to metadata-only: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const upsertOk = vectorStore.upsertQa(
      qaId, sessionKey, sessionId || "",
      pending.content, accumulatedAnswer, combinedText,
      pending.recordId,
      generateL0RecordId(sessionKey, lastTs),
      pending.timestamp, lastTs,
      qaEmbedding,
      status,
    );

    if (upsertOk) {
      logger?.debug?.(`${TAG} [QA-vec-index] Q-A pair written: ${qaId}`);
      return true;
    }
    const reason = !vectorStore?.isReady?.() ? "vectorStore not ready"
      : "upsertQa returned false (degraded mode or tx failure)";
    logger?.info?.(`${TAG} [QA-vec-index] ❌ Q-A pair FAILED: ${qaId}, reason: ${reason}`);
    return false;
  } catch (err) {
    logger?.warn?.(`${TAG} [QA-vec-index] FAILED to write Q-A pair: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/**
 * 超时 pending 的统一落库：
 * - 已累计 AI 回复 → 写 QA 对（active/ack）
 * - 没有回复 → 写 orphan_messages（保持原行为）
 * 关键点：超时不再直接 delete，避免稀疏对话（下一条 user 超过 10 分钟）永远不产生 QA。
 */
async function flushExpiredPending(
  sessionKey: string,
  pending: PendingUserMsg,
  vectorStore: VectorStore | undefined,
  embeddingService: EmbeddingService | undefined,
  logger: Logger | undefined,
): Promise<"qa" | "orphan" | "skip"> {
  if (!vectorStore) return "skip";
  const sessionId = pending.sessionId;
  if (pending.pendingAnswer && pending.pendingAnswer.trim().length > 0) {
    const ok = await writeQaPair(
      pending,
      pending.pendingAnswer,
      pending.lastAssistantTimestamp ?? pending.timestamp,
      sessionKey,
      sessionId,
      vectorStore,
      embeddingService,
      logger,
      isAckOrPolluted(pending.content, pending.pendingAnswer) ? "ack" : "active",
    );
    return ok ? "qa" : "skip";
  }
  try {
    const orphanEmbedding = embeddingService
      ? await embeddingService.embed(pending.content.slice(0, 800))
      : undefined;
    vectorStore.upsertOrphan(
      pending.recordId,
      sessionKey,
      sessionId || "",
      "user",
      pending.content,
      "timeout",
      pending.timestamp,
      orphanEmbedding,
    );
    return "orphan";
  } catch (err) {
    logger?.warn?.(
      `${TAG} [Pending-flush] Failed to write orphan: ${err instanceof Error ? err.message : String(err)}`,
    );
    return "skip";
  }
}

// 定时器需要最近一次 performAutoCapture 的依赖，才能把超时 pending 落成 QA。
let activeVectorStore: VectorStore | undefined;
let activeEmbeddingService: EmbeddingService | undefined;
let activeLogger: Logger | undefined;

// 定时清理超时消息（每30秒检查一次）：有答案写 QA，无答案写 orphan，绝不静默删除。
setInterval(async () => {
  const now = Date.now();
  for (const [sessionKey, pending] of pendingUserMsgCache.entries()) {
    if (now <= pending.timeoutAt) continue;
    // 先摘除，防止与新 user 消息的配对分支重复写同一条 QA
    pendingUserMsgCache.delete(sessionKey);
    const result = await flushExpiredPending(
      sessionKey,
      pending,
      activeVectorStore,
      activeEmbeddingService,
      activeLogger,
    );
    if (result !== "skip") {
      activeLogger?.info?.(
        `${TAG} [Pending-flush] expired pending → ${result}, session=${sessionKey}, q="${pending.content.slice(0, 30)}..."`,
      );
    }
  }
}, 30_000);

export async function performAutoCapture(params: {
  messages: unknown[];
  sessionKey: string;
  sessionId?: string;
  cfg: MemoryTdaiConfig;
  pluginDataDir: string;
  logger?: Logger;
  scheduler?: MemoryPipelineManager;
  /** Clean original user prompt from before_prompt_build cache (pre-prependContext). */
  originalUserText?: string;
  /**
   * Number of messages in the session at before_prompt_build time.
   * Used by l0-recorder to locate the exact user message that originalUserText
   * corresponds to: rawMessages[originalUserMessageCount] is the polluted user message.
   */
  originalUserMessageCount?: number;
  /** Epoch ms when the plugin was registered (cold-start time).
   *  Used as fallback cursor when checkpoint has no prior timestamp —
   *  prevents the first agent_end from dumping all session history into L0. */
  pluginStartTimestamp?: number;
  /** VectorStore for L0 vector indexing (optional). */
  vectorStore?: VectorStore;
  /** EmbeddingService for L0 vector indexing (optional). */
  embeddingService?: EmbeddingService;
}): Promise<AutoCaptureResult> {
  const {
    messages, sessionKey, sessionId, cfg, pluginDataDir, logger, scheduler,
    originalUserText, originalUserMessageCount, pluginStartTimestamp,
    vectorStore, embeddingService,
  } = params;
  const tCaptureStart = performance.now();

  // 供 30s 超时定时器使用：把有答案的 pending 落成 QA，而不是静默删除。
  activeVectorStore = vectorStore;
  activeEmbeddingService = embeddingService;
  activeLogger = logger;

  const checkpoint = new CheckpointManager(pluginDataDir, logger);

  // ============================
  // Pre-step: 处理超时的 pending 消息
  // 有累计答案 → 写 QA 对；无答案 → 写 orphan_messages（不再静默丢弃）
  // ============================
  if (vectorStore) {
    const now = Date.now();
    for (const [pendingSessionKey, pending] of pendingUserMsgCache.entries()) {
      if (now <= pending.timeoutAt) continue;
      pendingUserMsgCache.delete(pendingSessionKey);
      const result = await flushExpiredPending(
        pendingSessionKey,
        pending,
        vectorStore,
        embeddingService,
        logger,
      );
      if (result === "qa") {
        logger?.debug?.(`${TAG} [Pre-step] Timeout pending written as QA: ${pending.recordId}`);
      } else if (result === "orphan") {
        logger?.debug?.(`${TAG} [Pre-step] Timeout pending written to orphan: ${pending.recordId}`);
      }
    }
  }

  // ============================
  // Step 1 + 2: L0 recording + checkpoint update (ATOMIC)
  // ============================
  // These steps are combined inside captureAtomically() to prevent the race
  // condition where two concurrent agent_end events both read the same stale
  // cursor and produce duplicate L0 records. The file lock is held for the
  // entire read-cursor → recordConversation → advance-cursor sequence.
  const tL0RecordStart = performance.now();
  let filteredMessages: ConversationMessage[] = [];
  try {
    await checkpoint.captureAtomically(
      sessionKey,
      pluginStartTimestamp,
      async (afterTimestamp) => {
        logger?.debug?.(`${TAG} L0 capture cursor (per-session, atomic): afterTimestamp=${afterTimestamp} session=${sessionKey}`);

        if (afterTimestamp === pluginStartTimestamp && pluginStartTimestamp && pluginStartTimestamp > 0) {
          logger?.debug?.(
            `${TAG} No per-session checkpoint cursor found for session=${sessionKey} — ` +
            `using pluginStartTimestamp as floor: ` +
            `${afterTimestamp} (${new Date(afterTimestamp).toISOString()})`,
          );
        }

        filteredMessages = await recordConversation({
          sessionKey,
          sessionId,
          rawMessages: messages,
          baseDir: pluginDataDir,
          logger,
          originalUserText,
          afterTimestamp,
          originalUserMessageCount,
        });

        if (filteredMessages.length === 0) {
          return null; // Nothing captured — cursor stays unchanged
        }

        logger?.debug?.(`${TAG} L0 recorded: ${filteredMessages.length} messages for session ${sessionKey}`);
        const maxTs = Math.max(...filteredMessages.map((m) => m.timestamp));
        return { maxTimestamp: maxTs, messageCount: filteredMessages.length };
      },
    );
  } catch (err) {
    logger?.error(`${TAG} L0 recording failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  const tL0RecordEnd = performance.now();

  // ============================
  // Step 1.5: L0 metadata-only write (no vectors)
  // 2026-04-08: L0向量写入已移除，改为 Q-A 配对索引
  // l0_conversations 仍写入用于审计，但不再生成 l0_vec
  // ============================
  const tL0VecStart = performance.now();
  let l0VectorsWritten = 0; // 始终为0，l0_vec写入已禁用

  if (filteredMessages.length > 0 && vectorStore) {
    const now = new Date().toISOString();
    logger?.debug?.(`${TAG} [L0-meta] Writing ${filteredMessages.length} message(s) metadata only (no vectors)`);
    for (let i = 0; i < filteredMessages.length; i++) {
      const msg = filteredMessages[i];
      try {
        const l0Record: L0VectorRecord = {
          id: generateL0RecordId(sessionKey, i),
          sessionKey,
          sessionId: sessionId || "",
          role: msg.role,
          messageText: msg.content,
          recordedAt: now,
          timestamp: msg.timestamp,
        };
        // 传入 undefined embedding 只写 metadata 不写向量
        vectorStore.upsertL0(l0Record, undefined);
      } catch (err) {
        logger?.warn?.(`${TAG} [L0-meta] FAILED for message ${i}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  const tL0VecEnd = performance.now();

  // ============================
  // Step 2.5: Q-A Pair vector indexing (主要检索源)
  // 2026-04-08: 改为延迟配对模式，1.5分钟超时
  // ============================
  const tQaStart = performance.now();
  let qaPairsWritten = 0;

  // 使用 session 级别的 pending 缓存进行延迟配对
  if (filteredMessages.length > 0 && vectorStore && embeddingService) {
    logger?.debug?.(`${TAG} [QA-vec-index] Processing ${filteredMessages.length} message(s) with deferred pairing`);

    for (const msg of filteredMessages) {
      const now = Date.now();

      if (msg.role === "user") {
        // 用户消息：检查是否有 pending 的 user 消息（连续发问情况）
        const existingPending = getPendingUserMsg(sessionKey);
        if (existingPending) {
          if (existingPending.pendingAnswer) {
            // 前一个用户消息已有累计的 AI 回复 → 创建完整 QA 对
            logger?.debug?.(`${TAG} [QA-vec-index] Previous user msg has accumulated answer, writing QA pair`);
            await writeQaPair(
              existingPending, existingPending.pendingAnswer,
              existingPending.lastAssistantTimestamp ?? now,
              sessionKey, sessionId, vectorStore, embeddingService, logger,
              isAckOrPolluted(existingPending.content, existingPending.pendingAnswer) ? "ack" : "active",
            );
            qaPairsWritten++;
            clearPendingUserMsg(sessionKey);
          } else {
            // 前一个用户消息超时无回复，写入 orphan_messages
            logger?.debug?.(`${TAG} [QA-vec-index] Previous user msg expired, writing to orphan_messages`);
            try {
              const orphanEmbedding = await embeddingService?.embed(existingPending.content.slice(0, 800));
              vectorStore?.upsertOrphan(
                existingPending.recordId,
                sessionKey,
                sessionId || "",
                "user",
                existingPending.content,
                "timeout",
                existingPending.timestamp,
                orphanEmbedding,
              );
            } catch (err) {
              logger?.warn?.(`${TAG} [QA-vec-index] Failed to write orphan: ${err instanceof Error ? err.message : String(err)}`);
            }
            clearPendingUserMsg(sessionKey);
          }
        }
        // 暂存当前用户消息，等待 AI 回复
        setPendingUserMsg(sessionKey, {
          content: msg.content,
          timestamp: msg.timestamp,
          recordId: generateL0RecordId(sessionKey, now),
          timeoutAt: now + 1_800_000, // 30分钟超时
          sessionId,
        });
        logger?.debug?.(`${TAG} [QA-vec-index] User msg pending, waiting for assistant reply (30min timeout)`);

      } else if (msg.role === "assistant") {
        // AI 回复：累计到 pendingAnswer，不立即配对
        const pending = getPendingUserMsg(sessionKey);
        if (pending) {
          // 检查是否超时
          if (now > pending.timeoutAt) {
            if (pending.pendingAnswer) {
              // 超时但有已累计的回复 → 写入 QA 对
              logger?.debug?.(`${TAG} [QA-vec-index] Pending user msg timeout with accumulated answer, writing QA pair`);
              await writeQaPair(
                pending, pending.pendingAnswer, pending.lastAssistantTimestamp ?? now,
                sessionKey, sessionId, vectorStore, embeddingService, logger,
                isAckOrPolluted(pending.content, pending.pendingAnswer) ? "ack" : "active",
              );
              qaPairsWritten++;
            } else {
              logger?.debug?.(`${TAG} [QA-vec-index] Pending user msg expired with no answer, discarding`);
            }
            clearPendingUserMsg(sessionKey);
          } else if (pending.content.length > 3 && msg.content.length > 5) {
            // 累计 AI 回复到 pendingAnswer
            pending.pendingAnswer = pending.pendingAnswer
              ? pending.pendingAnswer + '\n' + msg.content
              : msg.content;
            pending.lastAssistantTimestamp = msg.timestamp;
            setPendingUserMsg(sessionKey, pending);
            logger?.debug?.(
              `${TAG} [QA-vec-index] Accumulated assistant reply, total: ${pending.pendingAnswer.length} chars`,
            );
          }
        } else {
          // 无对应用户消息的 AI 回复（可能是系统提示回复）
          logger?.debug?.(`${TAG} [QA-vec-index] Assistant msg without pending user msg, skipping`);
        }
      }
      // system/tool 消息忽略（不配对）
    }
    logger?.debug?.(`${TAG} [QA-vec-index] DONE: ${qaPairsWritten} Q-A pairs written`);
  } else if (filteredMessages.length > 0) {
    logger?.debug?.(`${TAG} [QA-vec-index] SKIPPED: msgs=${filteredMessages.length}, vectorStore=${!!vectorStore}, embeddingService=${!!embeddingService}`);
  }
  const tQaEnd = performance.now();

  // ============================
  // Step 2.6: WAL Protocol (proactive-agent)
  // 检测关键信息：修正、决策、偏好、专有名词、数值
  // ============================
  const tWalStart = performance.now();
  for (const msg of filteredMessages) {
    if (msg.role === 'user' && msg.content) {
      const walResult = shouldWriteToWAL(msg.content);
      if (walResult.shouldWrite && walResult.type) {
        logger?.info(`${TAG} [WAL] Detected ${walResult.type}: ${walResult.detail.substring(0, 50)}...`);
        
        await updateSessionState({
          decision: walResult.type === 'decision' ? walResult.detail : undefined,
          correction: walResult.type === 'correction' ? walResult.detail : undefined,
          detail: walResult.detail,
        }, logger);
      }
    }
    
    // 同时检查是否需要写入 working buffer（context > 60%）
    // 这里需要从 context-optimizer 获取 context 百分比，暂时跳过
    // 因为 working buffer 主要在 before_prompt_build hook 中处理
  }
  const tWalEnd = performance.now();

  // ============================
  // Step 3: Notify scheduler of this conversation round
  // ============================
  const tNotifyStart = performance.now();
  // Pass empty array: L1 Runner reads from VectorStore DB (or L0 JSONL fallback), not from in-memory buffers.
  if (scheduler) {
    await scheduler.notifyConversation(sessionKey, []);
    logger?.debug?.(`${TAG} Scheduler notified of conversation round (sessionKey=${sessionKey})`);

    const totalMs = performance.now() - tCaptureStart;
    logger?.info(
      `${TAG} ⏱ Capture timing: total=${totalMs.toFixed(0)}ms, ` +
      `l0Record+checkpoint=${(tL0RecordEnd - tL0RecordStart).toFixed(0)}ms, ` +
      `l0VecIndex=${(tL0VecEnd - tL0VecStart).toFixed(0)}ms ` +
      `(msgs=${filteredMessages.length}), ` +
      `qaVecIndex=${(tQaEnd - tQaStart).toFixed(0)}ms ` +
      `(pairs=${qaPairsWritten}), ` +
      `wal=${(tWalEnd - tWalStart).toFixed(0)}ms, ` +
      `notify=${(performance.now() - tNotifyStart).toFixed(0)}ms`,
    );

    return {
      schedulerNotified: true,
      l0RecordedCount: filteredMessages.length,
      l0VectorsWritten,
      qaPairsWritten,
      filteredMessages,
    };
  }

  const totalMs = performance.now() - tCaptureStart;
  logger?.info(
    `${TAG} ⏱ Capture timing: total=${totalMs.toFixed(0)}ms, ` +
    `l0Record+checkpoint=${(tL0RecordEnd - tL0RecordStart).toFixed(0)}ms, ` +
    `l0VecIndex=${(tL0VecEnd - tL0VecStart).toFixed(0)}ms ` +
    `(msgs=${filteredMessages.length}), ` +
    `qaVecIndex=${(tQaEnd - tQaStart).toFixed(0)}ms ` +
    `(pairs=${qaPairsWritten}), ` +
    `notify=${(performance.now() - tNotifyStart).toFixed(0)}ms`,
  );

  logger?.debug?.(`${TAG} No scheduler provided, skipping notification`);
  return {
    schedulerNotified: false,
    l0RecordedCount: filteredMessages.length,
    l0VectorsWritten,
    qaPairsWritten,
    filteredMessages,
  };
}
