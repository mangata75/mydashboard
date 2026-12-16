/**
 * auto-recall hook (v4): injects relevant memories + persona into agent context
 * before the agent starts processing.
 *
 * - Searches L1 memories using configurable strategy (keyword / embedding / hybrid)
 *   - keyword: FTS5 BM25 (requires FTS5; returns empty if unavailable)
 *   - embedding: VectorStore cosine similarity
 *   - hybrid: keyword + embedding merged with RRF
 * - L3 persona injection (full content)
 * - L2 profile injection (核心特征 + 用户偏好 + 隐性信号, extracted from L3)
 */

import fs from "node:fs/promises";
import path from "node:path";
import type { MemoryTdaiConfig } from "../config.js";
// [D] readSceneIndex import removed: dead import in injection stage (only used in persona-generator/scene-extractor write-back stage)
import { stripSceneNavigation } from "../scene/scene-navigation.js";
import type { MemoryRecord } from "../record/l1-reader.js";
import type { VectorStore, VectorSearchResult, FtsSearchResult } from "../store/vector-store.js";
import { buildFtsQuery } from "../store/vector-store.js";
import type { EmbeddingService } from "../store/embedding.js";
import { sanitizeText, isPollutedReply } from "../utils/sanitize.js";
import { selectMMR, type MmrCandidate } from "../utils/mmr.js";

const TAG = "[memory-tdai] [recall]";

// ============================
// Temporal Decay — Layered Recency Bias
// ============================
// L3 (persona): no decay — stable identity
// L2 (scene): very weak decay — only prevent ancient scenes
// L1 (structured memories): medium decay — 15-30 days fade
// QA/Orphan (recent conversations): strong decay — 3-7 days significant

/**
 * Apply exponential temporal decay to a score.
 * @param score - Original score (0-1)
 * @param timestamp - Memory timestamp (epoch ms)
 * @param lambda - Decay coefficient (higher = faster decay)
 * @param maxAgeDays - Maximum age in days (older memories get score 0)
 * @returns Decayed score
 */
function applyTemporalDecay(score: number, timestamp: number, lambda: number, maxAgeDays: number): number {
  if (lambda <= 0) return score; // No decay for L3 (persona)
  if (!timestamp || timestamp <= 0) return score; // No timestamp, no decay

  const now = Date.now();
  const ageMs = now - timestamp;
  const ageDays = ageMs / (24 * 60 * 60 * 1000);

  // Filter out ancient memories
  if (ageDays > maxAgeDays) return 0;

  // Exponential decay: score * exp(-lambda * days)
  const decayFactor = Math.exp(-lambda * ageDays);
  return score * decayFactor;
}

/**
 * Get appropriate lambda and timestamp for different memory types.
 * Returns null if memory should be filtered out (too old).
 */
function getTemporalDecayParams(
  type: "l1" | "qa" | "orphan" | "fts" | "l2" | "l3",
  cfg: MemoryTdaiConfig,
  timestamp?: number
): { lambda: number; timestamp: number } | null {
  const decayCfg = cfg.recall?.temporalDecay;
  if (!decayCfg) return { lambda: 0, timestamp: timestamp ?? Date.now() };

  const maxAgeMs = decayCfg.maxAgeDays * 24 * 60 * 60 * 1000;
  const memTime = timestamp ?? Date.now();

  // Check max age
  if (Date.now() - memTime > maxAgeMs) return null;

  switch (type) {
    case "l1":
    case "fts": // FTS results are from L1
      return { lambda: decayCfg.l1Lambda, timestamp: memTime };
    case "qa":
      return { lambda: decayCfg.qaLambda, timestamp: memTime };
    case "orphan":
      return { lambda: decayCfg.orphanLambda, timestamp: memTime };
    case "l2":
      return { lambda: decayCfg.l2Lambda, timestamp: memTime };
    case "l3":
      return { lambda: decayCfg.l3Lambda, timestamp: memTime }; // Should be 0
    default:
      return { lambda: 0, timestamp: memTime };
  }
}

/**
 * Memory tools usage guide — injected at the end of memory context so the
 * main agent knows how to actively retrieve deeper information.
 */
const MEMORY_TOOLS_GUIDE = `<memory-tools-guide>
## 记忆工具调用指南

当上方注入的记忆片段不足以回答用户问题时，可主动调用以下工具获取更多信息：

- **tdai_memory_search**：搜索结构化记忆（L1），适用于回忆用户偏好、历史事件节点、规则等关键信息。
- **tdai_conversation_search**：搜索原始对话（L0），适用于查找具体消息原文、时间线、上下文细节；也可用于补充或校验 memory_search 的结果。
- **read_file**（Scene Navigation 中的路径）：当已定位到相关情境，且需要该场景的完整画像、事件经过或阶段结论时使用。
</memory-tools-guide>`

/**
 * [P0-3] Extract ALL sections with the given name from scene block content.
 *
 * Bug fix: some scene files (161KB/162KB) contain DUPLICATE `## 用户核心特征`
 * headers (2-3 occurrences). The old implementation only took the first
 * occurrence → later core features were silently dropped. This version finds
 * every occurrence and merges them (deduplicated by exact line block), so no
 * content is lost.
 *
 * Returns the merged content (empty string if no section found).
 */
function extractSection(content: string, sectionName: string): string {
  // Find ALL occurrences of the section header
  const headerRegex = new RegExp(`^## ${sectionName}`, "gm");
  const matches: Array<{ index: number; len: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = headerRegex.exec(content)) !== null) {
    matches.push({ index: m.index, len: m[0].length });
  }
  if (matches.length === 0) return "";

  // Collect content of each occurrence (from its header to the next ## header)
  const parts: string[] = [];
  for (let i = 0; i < matches.length; i++) {
    const startIndex = matches[i].index;
    const headerLen = matches[i].len;
    // Next `## ` header after this one (any section name)
    const nextHeaderRegex = /\n## /g;
    nextHeaderRegex.lastIndex = startIndex + headerLen;
    const nextMatch = nextHeaderRegex.exec(content);
    const endIndex = nextMatch ? nextMatch.index : content.length;

    const sectionContent = content.substring(startIndex, endIndex);
    const lines = sectionContent.split("\n");
    const body = lines.slice(1).join("\n").trim();
    if (body) parts.push(body);
  }

  if (parts.length === 0) return "";

  // Deduplicate identical blocks (exact match) while preserving order
  const seen = new Set<string>();
  const uniqueParts: string[] = [];
  for (const p of parts) {
    if (!seen.has(p)) {
      seen.add(p);
      uniqueParts.push(p);
    }
  }

  return uniqueParts.join("\n\n");
}

/**
 * [A1+A3+C] L2 injection: top-k scene selection by heat + keyword relevance,
 * then per-section truncation to control injection size.
 *
 * A3: Only process top-K scenes (by heat + keyword match) instead of all 12 files.
 * A1: Truncate each merged section to a hard char limit.
 * C: 用户偏好 limit reduced (persona Chapter 3 already covers core preferences → dedup).
 *
 * Limits (chars per section after merge):
 *   核心特征: ≤ 300, 用户偏好: ≤ 200, 隐性信号: ≤ 300
 */
const L2_LIMITS = { core: 300, pref: 200, implicit: 300 };
const L2_TOP_K = 3;

/**
 * Time-curve decay for L2 scene heat (half-life model).
 *
 * Cumulative heat only grows (UPDATE +1 / MERGE sum+1) — it reflects total
 * lifetime activity, not current relevance. Multiplying by a half-life decay
 * converts it into a "recent activity" weight, so a low-heat but freshly-active
 * scene can challenge a stale high-heat scene in top-K selection (mitigates the
 * L2 马太效应 blind spot).
 *
 *   score = heat * 0.5^(ageDays / halfLifeDays)
 *
 * @param heat - cumulative heat stored in scene META / scene_index
 * @param updated - ISO timestamp of last scene update; missing/invalid → no decay
 * @param halfLifeDays - half-life in days (default 15)
 * @param now - current epoch ms (injectable for tests)
 */
export function applyHeatDecay(heat: number, updated: string | undefined, halfLifeDays: number = 15, now: number = Date.now()): number {
  if (!updated || heat <= 0) return heat;
  const updatedMs = new Date(updated).getTime();
  if (Number.isNaN(updatedMs)) return heat;
  const ageDays = (now - updatedMs) / 86400000;
  if (ageDays <= 0) return heat; // future-dated or updated just now → keep full heat
  return heat * Math.pow(0.5, ageDays / halfLifeDays);
}

export async function extractL2FromSceneBlocks(dataDir: string, userText?: string, l2HeatHalfLifeDays: number = 15, agentId: string = "main"): Promise<string> {
  // L2 隔离：主 agent(main) 读全局 scene_blocks/；专家 agent 读 scene_blocks/<agentId>/（2026-09-04 D1/D2 隔离改造）
  const blocksDir = agentId === "main"
    ? path.join(dataDir, "scene_blocks")
    : path.join(dataDir, "scene_blocks", agentId);

  // 1. Read scene_index.json for heat values + summaries (A3: ranking)
  interface SceneIdxEntry { filename: string; heat: number; summary: string; }
  let sceneIndex: SceneIdxEntry[] = [];
  try {
    const idxRaw = await fs.readFile(path.join(dataDir, ".metadata", "scene_index.json"), "utf-8");
    sceneIndex = JSON.parse(idxRaw);
  } catch {
    // No index file → fallback to all files
  }

  let targetFiles: string[];

  if (sceneIndex.length > 0) {
    // 2. A3: Rank scenes by heat + keyword relevance to userText
    const userKeywords = userText
      ? userText.toLowerCase().split(/[\s,，。、；;:?？!！()（）]+/).filter(w => w.length >= 2)
      : [];

    const scored = sceneIndex.map(e => {
      // 时间曲线降权: 累计 heat × 半衰期衰减 → 近期活跃度权重
      let score = applyHeatDecay(e.heat || 0, e.updated, l2HeatHalfLifeDays);
      if (userKeywords.length > 0) {
        const sumLower = (e.summary || "").toLowerCase();
        const nameLower = (e.filename || "").toLowerCase();
        for (const kw of userKeywords) {
          if (sumLower.includes(kw) || nameLower.includes(kw)) score += 50;
        }
      }
      return { filename: e.filename, score };
    });
    scored.sort((a, b) => b.score - a.score);
    targetFiles = scored.slice(0, L2_TOP_K).map(e => e.filename);
  } else {
    // Fallback: process all md files
    try {
      const allFiles = await fs.readdir(blocksDir);
      targetFiles = allFiles.filter(f => f.endsWith(".md"));
    } catch {
      return "";
    }
  }

  // 3. Extract sections from target files only (A3: top-k instead of all)
  let mergedCoreFeatures = "";
  let mergedPreferences = "";
  let mergedImplicitSignals = "";

  for (const file of targetFiles) {
    try {
      const content = await fs.readFile(path.join(blocksDir, file), "utf-8");
      const contentWithoutMeta = content.replace(/-----META-START-----[\s\S]*?-----META-END-----/, "").trim();

      const coreFeatures = extractSection(contentWithoutMeta, "用户核心特征");
      const preferences = extractSection(contentWithoutMeta, "用户偏好");
      const implicitSignals = extractSection(contentWithoutMeta, "隐性信号");

      if (coreFeatures) mergedCoreFeatures += (mergedCoreFeatures ? "\n\n" : "") + coreFeatures;
      if (preferences) mergedPreferences += (mergedPreferences ? "\n\n" : "") + preferences;
      if (implicitSignals) mergedImplicitSignals += (mergedImplicitSignals ? "\n\n" : "") + implicitSignals;
    } catch {
      // Skip unreadable files
    }
  }

  // 4. A1: Truncate each merged section to hard limit
  //    Truncation marker includes source filenames so agent can read_file on demand
  const truncateSection = (text: string, limit: number): string => {
    if (text.length <= limit) return text;
    return text.substring(0, limit).trimEnd() + `…(详见 scene_blocks/{${targetFiles.join(",")}})`;
  };

  const sections: string[] = [];
  if (mergedCoreFeatures) {
    sections.push(`## 核心特征\n${truncateSection(mergedCoreFeatures, L2_LIMITS.core)}`);
  }
  if (mergedPreferences) {
    sections.push(`## 用户偏好\n${truncateSection(mergedPreferences, L2_LIMITS.pref)}`);
  }
  if (mergedImplicitSignals) {
    sections.push(`## 隐性信号\n${truncateSection(mergedImplicitSignals, L2_LIMITS.implicit)}`);
  }

  return sections.join("\n\n");
}

interface Logger {
  debug?: (message: string) => void;
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

export interface RecallResult {
  /** Injected before user message (prepended to the user's prompt text by openclaw) */
  prependContext?: string;
  /** Appended to system prompt (all memory context: persona, scene navigation) */
  appendSystemContext?: string;
}

export async function performAutoRecall(params: {
  userText: string;
  actorId: string;
  sessionKey: string;
  cfg: MemoryTdaiConfig;
  pluginDataDir: string;
  logger?: Logger;
  vectorStore?: VectorStore;
  embeddingService?: EmbeddingService;
}): Promise<RecallResult | undefined> {
  const { userText, cfg, pluginDataDir, logger, vectorStore } = params;
  const actorId = params.actorId ?? "main";

  // L1/QA 检索已移至 Optimizer 插件
  // 此处只处理 L3 persona 和 L2 scene navigation 注入

  // Read persona (L3 layer)
  // L3 隔离：主 agent(main) 读全局 persona.md；专家 agent 读 persona-<agentId>.md（2026-09-04 D1/D2 隔离改造）
  let personaContent: string | undefined;
  try {
    const personaPath = actorId === "main"
      ? path.join(pluginDataDir, "persona.md")
      : path.join(pluginDataDir, `persona-${actorId}.md`);
    const raw = await fs.readFile(personaPath, "utf-8");
    personaContent = stripSceneNavigation(raw).trim();
    if (!personaContent) personaContent = undefined;
    logger?.debug?.(`${TAG} Persona loaded: ${personaContent ? `${personaContent.length} chars` : "empty"}`);
  } catch {
    logger?.debug?.(`${TAG} No persona file found (expected for new users)`);
  }

  // Extract L2 from scene_blocks (核心特征、用户偏好、隐性信号)
  let l2Profile: string | undefined;
  const l2HalfLife = cfg.recall?.temporalDecay?.l2HeatHalfLifeDays ?? 15;
  const extracted = await extractL2FromSceneBlocks(pluginDataDir, userText, l2HalfLife, actorId);
  if (extracted) {
    l2Profile = extracted;
    logger?.debug?.(`${TAG} L2 profile extracted from scene_blocks: ${l2Profile.length} chars`);
  }

  if (!personaContent && !l2Profile) {
    logger?.debug?.(`${TAG} No persona/profile to inject`);
    return undefined;
  }

  // All memory context → appendSystemContext (system prompt end)
  // Order: user-persona → L2 profile
  // Note: L1/QA memories now injected by Optimizer plugin
  const systemParts: string[] = [];
  if (personaContent) {
    systemParts.push(`<user-persona>\n${personaContent}\n</user-persona>`);
  }
  if (l2Profile) {
    systemParts.push(`<user-profile-lite>\n${l2Profile}\n</user-profile-lite>`);
  }

  // v4: QA 固定注入 2 条（最新 QA，不按相关性）
  let qaFixedLines: string[] = [];
  if (vectorStore) {
    try {
      const recentQA = vectorStore.getLatestQA(2);
      for (const qa of recentQA) {
        // 过滤 cron 会话
        if (qa.session_key?.includes(":cron:")) continue;
        // 过滤自动化内容
        if (qa.question?.includes('HEARTBEAT') || qa.question?.includes('System:') || qa.question?.includes('健康检查') || qa.question?.includes('性格分析') || qa.question?.includes('新闻简报')) continue;
        qaFixedLines.push(`[最新对话] Q: ${qa.question}\nA: ${qa.answer}`);
      }
      if (qaFixedLines.length > 0) {
        systemParts.push(`<recent-conversation>\n${qaFixedLines.join("\n\n")}\n</recent-conversation>`);
        logger?.debug?.(`${TAG} v4: Injected ${qaFixedLines.length} recent QA pair(s)`);
      }
    } catch (qaErr) {
      logger?.debug?.(`${TAG} v4: Failed to get latest QA: ${qaErr instanceof Error ? qaErr.message : String(qaErr)}`);
    }
  }

  // Append memory tools usage guide so the agent knows how to actively
  // retrieve deeper context when the injected snippets are not enough.
  if (systemParts.length > 0) {
    systemParts.push(MEMORY_TOOLS_GUIDE);
  }

  const appendSystemContext = systemParts.length > 0 ? systemParts.join("\n\n") : undefined;

  if (!appendSystemContext) {
    return undefined;
  }

  return { appendSystemContext };
}

// ============================
// Multi-strategy search dispatcher
// ============================

interface ScoredRecord {
  record: MemoryRecord;
  score: number;
}

/**
 * Search memories using the configured strategy.
 *
 * - "keyword": JSONL keyword-based (Jaccard similarity) — no embedding needed
 * - "embedding": VectorStore cosine similarity — requires vectorStore + embeddingService
 * - "hybrid": merge both keyword and embedding results with RRF (Reciprocal Rank Fusion)
 *
 * Falls back to keyword if embedding resources are unavailable.
 */
async function searchMemories(
  userText: string,
  pluginDataDir: string,
  cfg: MemoryTdaiConfig,
  logger: Logger | undefined,
  strategy: "keyword" | "embedding" | "hybrid",
  vectorStore?: VectorStore,
  embeddingService?: EmbeddingService,
): Promise<string[]> {
  // Strip gateway-injected inbound metadata (Sender, timestamps, media markers,
  // base64 image data, etc.) so FTS / embedding queries are based on pure user intent.
  const cleanText = sanitizeText(userText);

  if (cleanText.length < 2) {
    logger?.debug?.(`${TAG} Query too short for memory search (raw=${userText.length}, clean=${cleanText.length})`);
    return [];
  }

  if (cleanText.length !== userText.length) {
    logger?.debug?.(
      `${TAG} userText sanitized: ${userText.length} → ${cleanText.length} chars`,
    );
  }

  const maxResults = cfg.recall.maxResults ?? 5;
  const threshold = cfg.recall.scoreThreshold ?? 0.1;

  const embeddingAvailable = !!vectorStore && !!embeddingService;

  logger?.debug?.(
    `${TAG} [searchMemories] strategy=${strategy}, embeddingAvailable=${embeddingAvailable}, ` +
    `vectorStore=${vectorStore ? "available" : "UNAVAILABLE"}, ` +
    `embeddingService=${embeddingService ? "available" : "UNAVAILABLE"}, ` +
    `maxResults=${maxResults}, threshold=${threshold}`,
  );

  // Determine effective strategy (fall back to keyword if embedding not available)
  let effectiveStrategy = strategy;
  if ((strategy === "embedding" || strategy === "hybrid") && !embeddingAvailable) {
    logger?.warn?.(
      `${TAG} Strategy "${strategy}" requested but EmbeddingService not available, falling back to keyword`,
    );
    effectiveStrategy = "keyword";
  }

  logger?.debug?.(`${TAG} Search strategy: ${effectiveStrategy} (configured: ${strategy})`);

  try {
    if (effectiveStrategy === "keyword") {
      return await searchByKeyword(cleanText, pluginDataDir, maxResults, threshold, logger, vectorStore, cfg);
    }

    if (effectiveStrategy === "embedding") {
      // embedding 策略：L0(QA→Orphan) → L1 降级检索
      return await searchWithFallback(cleanText, maxResults, threshold, vectorStore!, embeddingService!, cfg, logger);
    }

    // Hybrid: FTS5 + L0(QA→Orphan) → L1 降级检索
    return await searchHybrid(cleanText, pluginDataDir, maxResults, threshold, vectorStore!, embeddingService!, cfg, logger);
  } catch (err) {
    logger?.warn?.(`${TAG} Memory search failed (strategy=${effectiveStrategy}): ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

// ============================
// Strategy: Keyword (FTS5 BM25, no in-memory fallback)
// ============================

async function searchByKeyword(
  userText: string,
  _pluginDataDir: string,
  maxResults: number,
  threshold: number,
  logger?: Logger,
  vectorStore?: VectorStore,
  cfg?: MemoryTdaiConfig,
): Promise<string[]> {
  // Prefer FTS5 if available
  if (vectorStore?.isFtsAvailable()) {
    const ftsQuery = buildFtsQuery(userText);
    if (ftsQuery) {
      logger?.debug?.(`${TAG} [keyword-fts] Using FTS5 BM25 search: query="${ftsQuery}"`);
      const ftsResults = vectorStore.ftsSearchL1(ftsQuery, maxResults * 2);
      if (ftsResults.length > 0) {
        logger?.debug?.(
          `${TAG} [keyword-fts] FTS5 raw results (${ftsResults.length}): ` +
          ftsResults.map((r) => `id=${r.record_id} score=${r.score.toFixed(6)}`).join(", "),
        );
        // 过滤 cron 会话 + 应用时序衰减
        const filtered = ftsResults
          .filter((r) => !r.session_key?.includes(":cron:"))
          .map((r) => {
            let score = r.score;
            // 应用时序衰减 (FTS 结果来自 L1，使用中等衰减)
            if (cfg) {
              const memTimestamp = r.timestamp_start ? new Date(r.timestamp_start).getTime() : 0;
              if (memTimestamp > 0) {
                const decayParams = getTemporalDecayParams("fts", cfg, memTimestamp);
                if (!decayParams) return { ...r, score: 0 };
                if (decayParams.lambda > 0) {
                  score = applyTemporalDecay(score, memTimestamp, decayParams.lambda, cfg.recall?.temporalDecay?.maxAgeDays ?? 365);
                }
              }
            }
            return { ...r, score };
          })
          .filter((r) => r.score >= threshold)
          .slice(0, maxResults);

        if (filtered.length > 0) {
          logger?.debug?.(`${TAG} [keyword-fts] FTS5 found ${filtered.length} results (from ${ftsResults.length} raw, threshold=${threshold}, skipped ${ftsResults.filter(r => r.session_key?.includes(":cron:")).length} cron)`);
          return filtered.map((r) => formatMemoryLine(ftsResultToFormatable(r)));
        }

        // BM25 absolute scores are unreliable when the document set is very
        // small (e.g. 1–3 records) because IDF approaches 0.  In that case,
        // trust FTS5's MATCH + rank ordering and return the top results anyway.
        if (ftsResults.length <= maxResults) {
          logger?.debug?.(
            `${TAG} [keyword-fts] All ${ftsResults.length} results below threshold=${threshold} ` +
            `but document set is small — returning all matched results`,
          );
          return ftsResults
            .filter((r) => !r.session_key?.includes(":cron:"))
            .map((r) => {
              let score = r.score;
              if (cfg) {
                const memTimestamp = r.timestamp_start ? new Date(r.timestamp_start).getTime() : 0;
                if (memTimestamp > 0) {
                  const decayParams = getTemporalDecayParams("fts", cfg, memTimestamp);
                  if (decayParams && decayParams.lambda > 0) {
                    score = applyTemporalDecay(score, memTimestamp, decayParams.lambda, cfg.recall?.temporalDecay?.maxAgeDays ?? 365);
                  }
                }
              }
              return { ...r, score };
            })
            .slice(0, maxResults)
            .map((r) => formatMemoryLine(ftsResultToFormatable(r)));
        }
        logger?.debug?.(`${TAG} [keyword-fts] FTS5 returned 0 results above threshold (from ${ftsResults.length} raw)`);
      }
    }
  }

  // FTS5 not available or returned no results — skip in-memory fallback to avoid O(N) full scan
  logger?.debug?.(`${TAG} [keyword] FTS5 unavailable or no results, skipping keyword search`);
  return [];
}

// ============================
// Strategy: Embedding (VectorStore cosine)
// ============================

async function searchByEmbedding(
  userText: string,
  maxResults: number,
  threshold: number,
  vectorStore: VectorStore,
  embeddingService: EmbeddingService,
  cfg: MemoryTdaiConfig,
  logger?: Logger,
): Promise<string[]> {
  logger?.debug?.(
    `${TAG} [embedding-search] START query="${userText.slice(0, 80)}...", maxResults=${maxResults}, threshold=${threshold}`,
  );
  const queryEmbedding = await embeddingService.embed(userText);
  logger?.debug?.(
    `${TAG} [embedding-search] Query embedding OK: dims=${queryEmbedding.length}, ` +
    `norm=${Math.sqrt(Array.from(queryEmbedding).reduce((s, v) => s + v * v, 0)).toFixed(4)}, ` +
    `searching top-${maxResults * 2}...`,
  );
  // Retrieve more candidates for subsequent filtering
  const vecResults: VectorSearchResult[] = vectorStore.search(queryEmbedding, maxResults * 2);

  if (vecResults.length === 0) {
    logger?.debug?.(`${TAG} [embedding-search] Returned 0 results`);
    return [];
  }

  logger?.debug?.(`${TAG} [embedding-search] Got ${vecResults.length} candidates, filtering by threshold=${threshold}`);
  for (const r of vecResults) {
    logger?.debug?.(
      `${TAG} [embedding-search] candidate id=${r.record_id}, score=${r.score.toFixed(4)}, ` +
      `type=${r.type}, content="${r.content.slice(0, 60)}..."`,
    );
  }

  // 应用时序衰减和过滤
  const decayedResults = vecResults
    .filter((r) => r.type !== "persona")  // ← 过滤 persona 类型（L3 不衰减）
    .filter((r) => !r.session_key?.includes(":cron:"))  // ← 过滤 cron 会话
    .map((r) => {
      let score = r.score;
      // 应用时序衰减 (L1: 中等衰减)
      const memTimestamp = r.timestamp_start ? new Date(r.timestamp_start).getTime() : 0;
      if (memTimestamp > 0) {
        const decayParams = getTemporalDecayParams("l1", cfg, memTimestamp);
        if (!decayParams) return { ...r, score: 0 }; // 超出最大年龄
        if (decayParams.lambda > 0) {
          score = applyTemporalDecay(score, memTimestamp, decayParams.lambda, cfg.recall?.temporalDecay?.maxAgeDays ?? 365);
        }
      }
      return { ...r, score };
    })
    .filter((r) => r.score >= threshold)
    .slice(0, maxResults);

  if (decayedResults.length > 0) {
    logger?.debug?.(`${TAG} [embedding-search] Found ${decayedResults.length} relevant memories above threshold (from ${vecResults.length} candidates, after temporal decay)`);
    return decayedResults.map((r) => formatMemoryLine(vectorResultToFormatable(r)));
  }

  logger?.debug?.(`${TAG} [embedding-search] No results above threshold ${threshold} after temporal decay`);
  return [];
}

// ============================
// Strategy: L0→L1 降级检索 (Q-A → Orphan → L1)
// ============================

/**
 * 三级降级检索策略：
 * 1. 优先检索 Q-A 配对 (qa_vec) - 对话上下文
 * 2. Q-A 不足 → 降级检索 orphan_messages - 超时未配对消息
 * 3. 仍不足 → 降级检索 L1 结构化记忆 (l1_vec)
 *
 * 这是为 auto-recall 设计的 L0 优先检索流程。
 */
async function searchWithFallback(
  userText: string,
  maxResults: number,
  threshold: number,
  vectorStore: VectorStore,
  embeddingService: EmbeddingService,
  cfg: MemoryTdaiConfig,
  logger?: Logger,
): Promise<string[]> {
  logger?.debug?.(
    `${TAG} [fallback-search] START query="${userText.slice(0, 80)}...", maxResults=${maxResults}`,
  );

  const queryEmbedding = await embeddingService.embed(userText);
  logger?.debug?.(
    `${TAG} [fallback-search] Embedding OK, dims=${queryEmbedding.length}`,
  );

  const lines: string[] = [];
  let remainingSlots = maxResults;

  // ── Step 1: 检索 Q-A 配对 ──
  logger?.debug?.(`${TAG} [fallback-search] Step 1: Searching QA pairs...`);
  const qaResults = vectorStore.searchQa(queryEmbedding, remainingSlots * 2);
  logger?.debug?.(`${TAG} [fallback-search] QA search returned ${qaResults.length} candidates`);

  for (const { qa_id, distance } of qaResults) {
    if (remainingSlots <= 0) break;
    let score = 1.0 - distance;

    const qa = vectorStore.getQa(qa_id);
    if (!qa) continue;

    // 过滤确认态/污染态 QA（ack：不进检索注入，保留可回溯；2026-09-01 补）
    if (qa.status === "ack") {
      logger?.debug?.(`${TAG} [fallback-search] Skipping ack QA: ${qa_id}`);
      continue;
    }
    // 兜底：存量 active 但内容为退化乱码的 QA（污染检测，防御历史漏标）
    if (isPollutedReply(qa.answer) || isPollutedReply(qa.question)) {
      logger?.info?.(`${TAG} [fallback-search] Skipping polluted QA: ${qa_id}`);
      continue;
    }
    // 过滤 cron 会话的 QA 对（自动化任务，非用户对话）
    if (qa.session_key?.includes(":cron:")) {
      logger?.debug?.(`${TAG} [fallback-search] Skipping cron QA: ${qa_id}`);
      continue;
    }
    // 过滤自动化内容
    if (qa.question?.includes('HEARTBEAT') || qa.question?.includes('System:') || qa.question?.includes('健康检查') || qa.question?.includes('性格分析') || qa.question?.includes('新闻简报')) {
      logger?.debug?.(`${TAG} [fallback-search] Skipping auto-content QA: ${qa_id}`);
      continue;
    }

    // 应用时序衰减 (QA: 强衰减)
    const decayParams = getTemporalDecayParams("qa", cfg, qa.a_timestamp);
    if (!decayParams) continue; // 超出最大年龄
    if (decayParams.lambda > 0) {
      score = applyTemporalDecay(score, qa.a_timestamp, decayParams.lambda, cfg.recall?.temporalDecay?.maxAgeDays ?? 365);
      if (score === 0) continue;
    }

    if (score < threshold) continue;

    lines.push(`[对话上下文] Q: ${qa.question}\nA: ${qa.answer}`);
    remainingSlots--;
  }

  logger?.debug?.(`${TAG} [fallback-search] QA results: ${maxResults - remainingSlots}/${maxResults}`);

  // ── Step 2: 如果 QA 不足，降级检索 orphan_messages ──
  if (remainingSlots > 0) {
    logger?.debug?.(`${TAG} [fallback-search] Step 2: QA insufficient, searching orphan messages...`);
    const orphanResults = vectorStore.searchOrphan(queryEmbedding, remainingSlots * 2);
    logger?.debug?.(`${TAG} [fallback-search] Orphan search returned ${orphanResults.length} candidates`);

    for (const { id, distance } of orphanResults) {
      if (remainingSlots <= 0) break;
      let score = (1.0 - distance) * 0.9; // orphan 稍微降权

      const orphan = vectorStore.getOrphan(id);
      if (!orphan) continue;

      // 应用时序衰减 (Orphan: 强衰减)
      const decayParams = getTemporalDecayParams("orphan", cfg, orphan.timestamp);
      if (!decayParams) continue;
      if (decayParams.lambda > 0) {
        score = applyTemporalDecay(score, orphan.timestamp, decayParams.lambda, cfg.recall?.temporalDecay?.maxAgeDays ?? 365);
        if (score === 0) continue;
      }

      if (score < threshold) continue;

      lines.push(`[未配对消息] ${orphan.role}: ${orphan.content}`);
      remainingSlots--;
    }

    logger?.debug?.(`${TAG} [fallback-search] After orphan: ${maxResults - remainingSlots}/${maxResults}`);
  }

  // ── Step 3: 如果仍不足，降级检索 L1 结构化记忆 ──
  if (remainingSlots > 0) {
    logger?.debug?.(`${TAG} [fallback-search] Step 3: Still insufficient, searching L1 memories...`);
    const l1Results = vectorStore.search(queryEmbedding, remainingSlots * 2);
    logger?.debug?.(`${TAG} [fallback-search] L1 search returned ${l1Results.length} candidates`);

    for (const r of l1Results) {
      if (remainingSlots <= 0) break;
      if (r.type === "persona") continue; // L3 不衰减，已在 Hybrid 中单独注入

      let score = r.score;

      // 过滤污染打标 L1（2026-09-01：metadata.polluted=true → 不进检索）
      if (r.metadata_json?.includes('"polluted":true')) {
        logger?.debug?.(`${TAG} [fallback-search] Skipping polluted L1: ${r.record_id}`);
        continue;
      }
      // 过滤 cron 会话的 L1 记忆（自动化任务产生的记忆不应在用户对话中召回）
      if (r.session_key?.includes(":cron:")) {
        logger?.debug?.(`${TAG} [fallback-search] Skipping cron L1: ${r.record_id}`);
        continue;
      }

      // v4: 状态权重调整 (stable=0.9, consensus=0.7, discussing=0.5)
      const statusWeight = r.status === "stable" ? 0.9 
        : r.status === "consensus" ? 0.7 
        : r.status === "discussing" ? 0.5 
        : 0.9;
      score = score * statusWeight;

      // 应用时序衰减 (L1: 中等衰减)
      const memTimestamp = r.timestamp_start ? new Date(r.timestamp_start).getTime() : 0;
      if (memTimestamp > 0) {
        const decayParams = getTemporalDecayParams("l1", cfg, memTimestamp);
        if (!decayParams) continue;
        if (decayParams.lambda > 0) {
          score = applyTemporalDecay(score, memTimestamp, decayParams.lambda, cfg.recall?.temporalDecay?.maxAgeDays ?? 365);
          if (score === 0) continue;
        }
      }

      if (score < threshold) continue;

      lines.push(formatMemoryLine(vectorResultToFormatable(r)));
      remainingSlots--;
    }

    logger?.debug?.(`${TAG} [fallback-search] After L1: ${maxResults - remainingSlots}/${maxResults}`);
  }

  logger?.debug?.(
    `${TAG} [fallback-search] DONE: ${lines.length} results (QA+Orphan+L1)`,
  );
  return lines;
}

// ============================
// ============================
// Strategy: Hybrid (FTS5 + L0→L1 降级)
// ============================

/**
 * Hybrid search: FTS5 + L0(QA→Orphan) → L1 降级检索
 * 
 * 检索顺序：
 * 1. FTS5 关键词检索 (l1_fts)
 * 2. L0 QA 向量检索 (qa_vec)
 * 3. QA 不足 → orphan_messages (orphan_vec)
 * 4. 仍不足 → L1 结构化记忆 (l1_vec)
 */
async function searchHybrid(
  userText: string,
  _pluginDataDir: string,
  maxResults: number,
  threshold: number,
  vectorStore: VectorStore,
  embeddingService: EmbeddingService,
  cfg: MemoryTdaiConfig,
  logger?: Logger,
): Promise<string[]> {
  const candidateK = maxResults * 2;
  const queryEmbedding = await embeddingService.embed(userText);

  logger?.debug?.(`${TAG} [hybrid] Embedding OK, dims=${queryEmbedding.length}`);

  // 并行检索所有源
  const [keywordResults, qaResults, orphanResults, l1Results] = await Promise.all([
    // 1. FTS5
    (async () => {
      try {
        if (vectorStore.isFtsAvailable()) {
          const ftsQuery = buildFtsQuery(userText);
          if (ftsQuery) return vectorStore.ftsSearchL1(ftsQuery, candidateK);
        }
        return [];
      } catch (err) {
        logger?.warn?.(`${TAG} Hybrid: FTS5 failed: ${err instanceof Error ? err.message : String(err)}`);
        return [];
      }
    })(),
    // 2. L0 QA
    (async () => {
      try {
        const results = vectorStore.searchQa(queryEmbedding, candidateK);
        logger?.debug?.(`${TAG} [hybrid] QA: ${results.length}`);
        return results;
      } catch (err) {
        logger?.warn?.(`${TAG} Hybrid: QA search failed: ${err instanceof Error ? err.message : String(err)}`);
        return [];
      }
    })(),
    // 3. L0 Orphan
    (async () => {
      try {
        const results = vectorStore.searchOrphan(queryEmbedding, candidateK);
        logger?.debug?.(`${TAG} [hybrid] Orphan: ${results.length}`);
        return results;
      } catch (err) {
        logger?.warn?.(`${TAG} Hybrid: Orphan search failed: ${err instanceof Error ? err.message : String(err)}`);
        return [];
      }
    })(),
    // 4. L1
    (async () => {
      try {
        const results = vectorStore.search(queryEmbedding, candidateK);
        logger?.debug?.(`${TAG} [hybrid] L1: ${results.length}`);
        return results;
      } catch (err) {
        logger?.warn?.(`${TAG} Hybrid: L1 search failed: ${err instanceof Error ? err.message : String(err)}`);
        return [];
      }
    })(),
  ]);

  // RRF 合并结果
  const RRF_K = 60;
  const mergedMap = new Map<string, { rrfScore: number; formatable: FormatableMemory; source: string }>();

  const addToMap = (
    id: string,
    formatable: FormatableMemory,
    rank: number,
    source: "qa" | "orphan" | "l1" | "fts",
    weight = 1.0,
    timestamp?: number
  ) => {
    // 应用时序衰减
    const decayParams = getTemporalDecayParams(source, cfg, timestamp);
    if (!decayParams) return; // 超出最大年龄，过滤掉

    let rrfScore = (1 / (RRF_K + rank + 1)) * weight;

    // 应用衰减
    if (decayParams.lambda > 0 && timestamp) {
      const decayed = applyTemporalDecay(rrfScore, timestamp, decayParams.lambda, cfg.recall.temporalDecay?.maxAgeDays ?? 365);
      rrfScore = decayed;
      if (decayed === 0) {
        logger?.debug?.(`${TAG} [hybrid] Filtered by temporal decay: ${id}, age > maxAgeDays`);
        return;
      }
    }

    const existing = mergedMap.get(id);
    if (existing) {
      existing.rrfScore += rrfScore;
    } else {
      mergedMap.set(id, { rrfScore, formatable, source });
    }
  };

  // 1. QA (最高权重, 强衰减)
  for (let rank = 0; rank < qaResults.length; rank++) {
    const { qa_id, distance } = qaResults[rank];
    const score = 1.0 - distance;
    if (score < threshold) continue;
    const qa = vectorStore.getQa(qa_id);
    if (!qa) continue;
    // 过滤确认态/污染态 QA（ack：不进检索注入，保留可回溯；2026-09-01 补）
    if (qa.status === "ack") {
      logger?.debug?.(`${TAG} [hybrid] Skipping ack QA: ${qa_id}`);
      continue;
    }
    // 兜底：存量 active 但内容为退化乱码的 QA（污染检测，防御历史漏标）
    if (isPollutedReply(qa.answer) || isPollutedReply(qa.question)) {
      logger?.info?.(`${TAG} [hybrid] Skipping polluted QA: ${qa_id}`);
      continue;
    }
    // 过滤 cron 会话的 QA 对（自动化任务，非用户对话）
    if (qa.session_key?.includes(":cron:")) {
      logger?.debug?.(`${TAG} [hybrid] Skipping cron QA: ${qa_id}`);
      continue;
    }
    // 过滤自动化内容
    if (qa.question?.includes('HEARTBEAT') || qa.question?.includes('System:') || qa.question?.includes('健康检查') || qa.question?.includes('性格分析') || qa.question?.includes('新闻简报')) {
      logger?.debug?.(`${TAG} [hybrid] Skipping auto-content QA: ${qa_id}`);
      continue;
    }
    // 使用回答的时间戳作为 QA 对的时间
    addToMap(qa_id, {
      type: "qa_pair",
      content: `Q: ${qa.question}\nA: ${qa.answer}`,
      scene_name: "对话上下文",
    }, rank, "qa", 1.2, qa.a_timestamp);
  }

  // 2. Orphan (次高权重, 强衰减)
  for (let rank = 0; rank < orphanResults.length; rank++) {
    const { id, distance } = orphanResults[rank];
    const score = 1.0 - distance;
    if (score < threshold) continue;
    const orphan = vectorStore.getOrphan(id);
    if (!orphan) continue;
    addToMap(id, {
      type: "orphan",
      content: `[${orphan.role}] ${orphan.content}`,
      scene_name: "未配对消息",
    }, rank, "orphan", 1.0, orphan.timestamp);
  }

  // 3. L1 (标准权重, 中等衰减) - v4: 状态权重调整
  for (let rank = 0; rank < l1Results.length; rank++) {
    const r = l1Results[rank];
    if (r.type === "persona") continue; // L3 不衰减
    if (r.score < threshold) continue;
    // 过滤污染打标 L1（2026-09-01：metadata.polluted=true → 不进检索）
    if (r.metadata_json?.includes('"polluted":true')) {
      logger?.debug?.(`${TAG} [hybrid] Skipping polluted L1: ${r.record_id}`);
      continue;
    }
    // 过滤 cron 会话的 L1 记忆（自动化任务产生的记忆不应在用户对话中召回）
    if (r.session_key?.includes(":cron:")) {
      logger?.debug?.(`${TAG} [hybrid] Skipping cron L1: ${r.record_id}`);
      continue;
    }
    // v4: 状态权重调整
    const statusWeight = r.status === "stable" ? 0.9 
      : r.status === "consensus" ? 0.7 
      : r.status === "discussing" ? 0.5 
      : 0.9;
    // 使用 timestamp_start 作为记忆时间
    const memTimestamp = r.timestamp_start ? new Date(r.timestamp_start).getTime() : 0;
    addToMap(r.record_id, vectorResultToFormatable(r), rank, "l1", statusWeight, memTimestamp || undefined);
  }

  // 4. FTS5 (基础权重, 中等衰减)
  for (let rank = 0; rank < keywordResults.length; rank++) {
    const r = keywordResults[rank];
    if (r.score < threshold) continue;
    // 过滤 cron 会话的 FTS5 结果
    if (r.session_key?.includes(":cron:")) {
      logger?.debug?.(`${TAG} [hybrid] Skipping cron FTS: ${r.record_id}`);
      continue;
    }
    // FTS 结果来自 L1，使用相同衰减
    const memTimestamp = r.timestamp_start ? new Date(r.timestamp_start).getTime() : 0;
    addToMap(r.record_id, {
      type: r.type,
      content: r.content,
      scene_name: r.scene_name,
    }, rank, "fts", 0.8, memTimestamp || undefined);
  }

  const ranked = [...mergedMap.entries()]
    .map(([id, value]) => ({ id, ...value }))
    .sort((a, b) => b.rrfScore - a.rrfScore);

  // MMR 多样性去重（默认关闭，cfg.recall.mmr.enabled 开启）：
  // 在 RRF 排序结果上取候选池 → 贪心选择「高相关 + 与已选低相似」，避免相似记忆霸占 top-N。
  //   - 纯本地计算：向量复用检索结果，无额外 embedding/LLM 调用（零 API 成本）
  //   - rel 用池内最大 rrfScore 归一化到 [0,1]，与余弦相似度同量纲
  //   - 向量按来源全池复用：l1/fts→l1_vec、qa→qa_vec、orphan→orphan_vec2（QA/Orphan 也参与多样性）
  //   - 取不到向量的候选（向量缺失）maxSim=0 安全退化
  //   - 任何异常 fallback 到纯 RRF 截断，绝不阻断召回
  type RankedEntry = { id: string; rrfScore: number; formatable: FormatableMemory; source: string };
  const mmrCfg = cfg.recall.mmr;
  let sorted: RankedEntry[];
  if (mmrCfg?.enabled && ranked.length > (mmrCfg.topN ?? maxResults)) {
    try {
      const topN = mmrCfg.topN ?? maxResults;
      const pool = ranked.slice(0, mmrCfg.candidatePool ?? 20);
      const maxRrf = pool[0]?.rrfScore ?? 1;
      // 按来源分组取向量（MMR 多样性全池生效，不再只查 L1）：
      //   l1/fts → l1_vec(record_id)、qa → qa_vec(qa_id)、orphan → orphan_vec2(id)
      const vecMap = new Map<string, Float32Array>();
      if (vectorStore) {
        for (const kind of ["l1", "qa", "orphan"] as const) {
          const ids = pool
            .filter((c) => (kind === "l1" ? c.source === "l1" || c.source === "fts" : c.source === kind))
            .map((c) => c.id);
          if (ids.length === 0) continue;
          const got = vectorStore.getVectorsByRecordIds(ids, kind);
          if (got && got.size > 0) {
            for (const [k, v] of got) vecMap.set(k, v);
          }
        }
      }

      const candidates: MmrCandidate[] = pool.map((c) => ({
        id: c.id,
        rel: maxRrf > 0 ? Math.min(1, c.rrfScore / maxRrf) : 0,
        vector: vecMap.get(c.id),
      }));

      const selected = selectMMR(candidates, { lambda: mmrCfg.lambda ?? 0.7, topN });
      const byId = new Map(ranked.map((c) => [c.id, c]));
      sorted = selected.map((s) => byId.get(s.id)!);
      // 观测：info 级输出 MMR 实际应用状态（diversified=yes 表示排序确有变化）
      logger?.info?.(
        `${TAG} [hybrid] MMR applied: pool=${pool.length}, kept=${sorted.length}, ` +
          `diversified=${sorted.some((s, i) => s.id !== pool[i]?.id) ? "yes" : "no"}, lambda=${mmrCfg.lambda ?? 0.7}`,
      );
    } catch (err) {
      logger?.warn?.(
        `${TAG} [hybrid] MMR failed, fallback to RRF order: ${err instanceof Error ? err.message : String(err)}`,
      );
      sorted = ranked.slice(0, maxResults);
    }
  } else {
    sorted = ranked.slice(0, maxResults);
  }

  if (sorted.length > 0) {
    logger?.debug?.(`${TAG} Hybrid found ${sorted.length} (QA=${qaResults.length}, Orphan=${orphanResults.length}, L1=${l1Results.length}, FTS=${keywordResults.length})`);
    return sorted.map(({ formatable }) => formatMemoryLine(formatable));
  }
  return [];
}


// ============================
// Unified memory line formatter
// ============================

/**
 * Format a single memory record into a rich natural-language line for prompt injection.
 *
 * Time semantics:
 *   - timestamp (点时间): when the activity/event happened, e.g. "2025-03-01 mentioned something"
 *   - activity_start_time / activity_end_time (段时间): activity time range, e.g. "trip from 2025-05-01 to 2025-05-10"
 *   - All three time fields may be empty/undefined — handled gracefully.
 *
 * Output examples:
 *   - [persona] 用户叫王小明，30岁，是一名软件工程师。
 *   - [episodic|旅行计划] 用户计划五月去日本旅行。(活动时间: 2025-05-01 ~ 2025-05-10)
 *   - [episodic] 用户今天加班到很晚。(活动时间: 2025-03-01)
 *   - [instruction] 用户要求回答时使用中文，保持简洁。
 */
interface FormatableMemory {
  type: string;
  content: string;
  scene_name?: string;
  /** Activity time range start (段时间 start), may be empty */
  activity_start_time?: string;
  /** Activity time range end (段时间 end), may be empty */
  activity_end_time?: string;
  /** Activity point-in-time (点时间: when it happened), may be empty */
  timestamp?: string;
}

function formatMemoryLine(m: FormatableMemory): string {
  // 1. Type tag + optional scene name
  const tag = m.scene_name ? `${m.type}|${m.scene_name}` : m.type;

  // 2. Content (core)
  let line = `- [${tag}] ${m.content}`;

  // 3. Time info — prefer activity_start/end range; fall back to timestamp as point-in-time
  const start = formatTimestamp(m.activity_start_time);
  const end = formatTimestamp(m.activity_end_time);
  const point = formatTimestamp(m.timestamp);

  if (start && end) {
    // 段时间: both start and end
    line += ` (活动时间: ${start} ~ ${end})`;
  } else if (start) {
    // 段时间: only start
    line += ` (活动时间: ${start}起)`;
  } else if (end) {
    // 段时间: only end
    line += ` (活动时间: 至${end})`;
  } else if (point) {
    // 点时间: single timestamp
    line += ` (活动时间: ${point})`;
  }
  // If all three are empty → no time info appended (graceful)

  return line;
}

/**
 * Format an ISO 8601 timestamp to a concise date or datetime string.
 * - If the time part is 00:00:00 → show date only (e.g. "2025-03-01")
 * - Otherwise → show date + time (e.g. "2025-03-01 14:30")
 * - Returns undefined for empty/invalid inputs.
 */
function formatTimestamp(ts: string | undefined): string | undefined {
  if (!ts) return undefined;
  // Try to parse ISO format: "2025-03-01T14:30:00.000Z" or "2025-03-01"
  const match = ts.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?/);
  if (!match) return undefined;
  const datePart = match[1];
  const timePart = match[2];
  if (!timePart || timePart === "00:00") {
    return datePart;
  }
  return `${datePart} ${timePart}`;
}

/**
 * Build a FormatableMemory from a full MemoryRecord (keyword search path).
 * Handles empty metadata, empty timestamps array gracefully.
 */
function recordToFormatable(record: MemoryRecord): FormatableMemory {
  const meta = record.metadata as { activity_start_time?: string; activity_end_time?: string } | undefined;
  return {
    type: record.type,
    content: record.content,
    scene_name: record.scene_name || undefined,
    activity_start_time: meta?.activity_start_time || undefined,
    activity_end_time: meta?.activity_end_time || undefined,
    timestamp: (record.timestamps && record.timestamps.length > 0) ? record.timestamps[0] : undefined,
  };
}

/**
 * Build a FormatableMemory from a VectorSearchResult (embedding search path).
 * Handles empty/invalid metadata_json, empty timestamp_str gracefully.
 */
function vectorResultToFormatable(r: VectorSearchResult): FormatableMemory {
  let activityStart: string | undefined;
  let activityEnd: string | undefined;
  if (r.metadata_json && r.metadata_json !== "{}") {
    try {
      const meta = typeof r.metadata_json === "string" ? JSON.parse(r.metadata_json) : r.metadata_json;
      activityStart = meta?.activity_start_time || undefined;
      activityEnd = meta?.activity_end_time || undefined;
    } catch { /* ignore parse errors — treat as no metadata */ }
  }
  return {
    type: r.type,
    content: r.content,
    scene_name: r.scene_name || undefined,
    activity_start_time: activityStart,
    activity_end_time: activityEnd,
    timestamp: r.timestamp_str || undefined,
  };
}

/**
 * Build a FormatableMemory from an FtsSearchResult (FTS5 keyword search path).
 * Handles empty/invalid metadata_json, empty timestamp_str gracefully.
 */
function ftsResultToFormatable(r: FtsSearchResult): FormatableMemory {
  let activityStart: string | undefined;
  let activityEnd: string | undefined;
  if (r.metadata_json && r.metadata_json !== "{}") {
    try {
      const meta = typeof r.metadata_json === "string" ? JSON.parse(r.metadata_json) : r.metadata_json;
      activityStart = meta?.activity_start_time || undefined;
      activityEnd = meta?.activity_end_time || undefined;
    } catch { /* ignore parse errors — treat as no metadata */ }
  }
  return {
    type: r.type,
    content: r.content,
    scene_name: r.scene_name || undefined,
    activity_start_time: activityStart,
    activity_end_time: activityEnd,
    timestamp: r.timestamp_str || undefined,
  };
}


