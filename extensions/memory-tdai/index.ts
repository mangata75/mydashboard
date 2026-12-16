
/**
 * memory-tdai v3: Four-layer memory system plugin for OpenClaw.
 *
 * Provides:
 * - L0: Automatic conversation recording (local JSONL)
 * - L1: Structured memory extraction (LLM + dedup)
 * - L2: Scene block management (LLM scene extraction)
 * - L3: Persona generation (LLM persona synthesis)
 *
 * All processing is local, zero external API dependencies.
 */

import fs from "node:fs";
import path from "node:path";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";

// 加载 .env 文件（从插件目录）
const envPath = path.join(import.meta.dirname || __dirname, '.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  envContent.split('\n').forEach(line => {
    const match = line.match(/^([^=]+)=(.*)$/);
    if (match) {
      const key = match[1].trim();
      const value = match[2].trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  });
  console.log('[memory-tdai] .env loaded for LLM configuration');
}
import { parseConfig } from "./src/config.js";
import type { MemoryTdaiConfig } from "./src/config.js";
import { performAutoRecall } from "./src/hooks/auto-recall.js";
import { performAutoCapture } from "./src/hooks/auto-capture.js";
import { registerCompressionHook, executeContextCompression } from "./src/hooks/context-compression-hook.js";
// [P1-2] TaskOrchestrator 模块改为惰性加载（默认禁用时零 import）：
//   DEFAULT_ORCHESTRATOR_CONFIG / DEFAULT_SCHEDULER_CONFIG / executeTaskOrchestration
//   均在 before_prompt_build 内按需动态 import，见下方 orchestratorEnabled 分支
import { MemoryPipelineManager } from "./src/utils/pipeline-manager.js";
import { SceneExtractor } from "./src/scene/scene-extractor.js";
import { CheckpointManager } from "./src/utils/checkpoint.js";
import { PersonaTrigger } from "./src/persona/persona-trigger.js";
import { PersonaGenerator } from "./src/persona/persona-generator.js";
import { resolveModelFromMainConfig, prewarmEmbeddedAgent } from "./src/utils/clean-context-runner.js";
import { SessionFilter } from "./src/utils/session-filter.js";
import { extractL1Memories } from "./src/record/l1-extractor.js";
import { readConversationMessagesGroupedBySessionId } from "./src/conversation/l0-recorder.js";
import type { ConversationMessage } from "./src/conversation/l0-recorder.js";
import { VectorStore } from "./src/store/vector-store.js";
import { createEmbeddingService } from "./src/store/embedding.js";
import type { EmbeddingService } from "./src/store/embedding.js";
import { executeMemorySearch, formatSearchResponse } from "./src/tools/memory-search.js";
import { executeConversationSearch, formatConversationSearchResponse } from "./src/tools/conversation-search.js";
import { LocalMemoryCleaner } from "./src/utils/memory-cleaner.js";
import { getCandidateTopics, processExtractionTopics, archiveStaleTopics, getTopicVersion } from "./src/record/topic-manager.js";

const TAG = "[memory-tdai]";

/**
 * Initialize all required data directories under the plugin data root.
 *
 * Called once at plugin registration time so downstream modules
 * (L0 recorder, L1 writer, scene extractor, persona generator, etc.)
 * don't need to lazily mkdir on every write — the directories are
 * guaranteed to exist from startup.
 *
 * Directory layout:
 *   <pluginDataDir>/
 *   ├── conversations/   — L0 daily JSONL shards (one message per line)
 *   ├── records/          — L1 daily JSONL shards (extracted memories)
 *   ├── scene_blocks/     — L2 scene block .md files (LLM-managed)
 *   ├── .metadata/        — checkpoint, scene_index.json
 *   └── .backup/          — rotating backups (persona, scene_blocks)
 */
function initDataDirectories(dataDir: string): void {
  const dirs = [
    "conversations",
    "records",
    "scene_blocks",
    ".metadata",
    ".backup",
  ];
  for (const sub of dirs) {
    fs.mkdirSync(path.join(dataDir, sub), { recursive: true });
  }
}

/**
 * Epoch ms when the plugin was registered (cold-start timestamp).
 * Used as a fallback cursor in performAutoCapture when no checkpoint
 * exists yet — prevents the first agent_end from dumping the entire
 * session history into L0.
 */
let pluginStartTimestamp = 0;

/**
 * Cache original user prompts and message counts across hooks.
 * - text: clean user prompt before prependContext injection
 * - ts: cache creation time (for TTL sweep)
 * - messageCount: session message count at before_prompt_build time,
 *   used as fallback slice offset if timestamp cursor is unreliable
 */
const pendingOriginalPrompts = new Map<string, { text: string; ts: number; messageCount: number }>();
const PROMPT_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const PROMPT_CACHE_MAX_SIZE = 10_000; // Hard limit to prevent unbounded growth in high-concurrency scenarios

let sharedMemoryCleaner: LocalMemoryCleaner | undefined;
let moduleVectorStore: VectorStore | undefined;
let moduleEmbeddingService: EmbeddingService | undefined;

function sweepStalePromptCache(): void {
  const now = Date.now();
  for (const [key, entry] of pendingOriginalPrompts) {
    if (now - entry.ts > PROMPT_CACHE_TTL_MS) {
      pendingOriginalPrompts.delete(key);
    }
  }
  // Hard limit: if Map is still too large after TTL sweep, evict oldest entries
  if (pendingOriginalPrompts.size > PROMPT_CACHE_MAX_SIZE) {
    const entries = [...pendingOriginalPrompts.entries()].sort((a, b) => a[1].ts - b[1].ts);
    const toEvict = entries.slice(0, entries.length - PROMPT_CACHE_MAX_SIZE);
    for (const [key] of toEvict) {
      pendingOriginalPrompts.delete(key);
    }
  }
}

export default function register(api: OpenClawPluginApi) {
  
  pluginStartTimestamp = Date.now();
  api.logger.info(
    `${TAG} Registering plugin ... ` +
    `startTimestamp=${pluginStartTimestamp} (${new Date(pluginStartTimestamp).toISOString()})`,
  );

  let cfg: MemoryTdaiConfig;
  // 方案 A (2026-09-03): pluginConfig 缺省 embedding 时从主配置兜底，
  // 防止「apiKey 空 → 误判 local(512)」导致 provider 震荡 / 维度不匹配。
  const rawPluginConfig = api.pluginConfig as Record<string, unknown> | undefined;
  const effectivePluginConfig = (() => {
    if (rawPluginConfig && rawPluginConfig.embedding) return rawPluginConfig;
    const mainEntry = (api.config as Record<string, any> | undefined)
      ?.plugins?.entries?.["memory-tdai"]?.config;
    if (mainEntry && mainEntry.embedding) {
      api.logger.info(`${TAG} [embedding] pluginConfig 缺省，从主配置兜底 embedding 配置`);
      return { ...(rawPluginConfig ?? {}), embedding: mainEntry.embedding };
    }
    return rawPluginConfig;
  })();
  try {
    cfg = parseConfig(effectivePluginConfig);
    api.logger.info(
      `${TAG} Config parsed: ` +
      `capture=${cfg.capture.enabled}, ` +
      `recall=${cfg.recall.enabled}(maxResults=${cfg.recall.maxResults}), ` +
      `extraction=${cfg.extraction.enabled}(dedup=${cfg.extraction.enableDedup}, maxMem=${cfg.extraction.maxMemoriesPerSession}), ` +
      `pipeline=(everyN=${cfg.pipeline.everyNConversations}, warmup=${cfg.pipeline.enableWarmup}, l1Idle=${cfg.pipeline.l1IdleTimeoutSeconds}s, l2DelayAfterL1=${cfg.pipeline.l2DelayAfterL1Seconds}s, l2Min=${cfg.pipeline.l2MinIntervalSeconds}s, l2Max=${cfg.pipeline.l2MaxIntervalSeconds}s, activeWindow=${cfg.pipeline.sessionActiveWindowHours}h), ` +
      `persona(triggerEvery=${cfg.persona.triggerEveryN}, backupCount=${cfg.persona.backupCount}, sceneBackupCount=${cfg.persona.sceneBackupCount}), ` +
      `memoryCleanup(enabled=${cfg.memoryCleanup.enabled}, retentionDays=${cfg.memoryCleanup.retentionDays ?? "(disabled)"}, cleanTime=${cfg.memoryCleanup.cleanTime}, l0Dir=${cfg.memoryCleanup.l0Dir}, l1Dir=${cfg.memoryCleanup.l1Dir})`,
    );
  } catch (err) {
    api.logger.error(`${TAG} Config parsing failed: ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }

  // Fallback: if extraction/persona model not explicitly configured, use agents.defaults.model
  if (!cfg.extraction.model || !cfg.persona.model) {
    const defaultModel = resolveModelFromMainConfig(api.config);
    if (defaultModel) {
      const ref = `${defaultModel.provider}/${defaultModel.model}`;
      if (!cfg.extraction.model) {
        cfg.extraction.model = ref;
        api.logger.info(`${TAG} Extraction model: fallback to agents.defaults.model (${ref})`);
      }
      if (!cfg.persona.model) {
        cfg.persona.model = ref;
        api.logger.info(`${TAG} Persona model: fallback to agents.defaults.model (${ref})`);
      }
    }
  }

  // If remote embedding config is incomplete, log a prominent error so the user knows
  if (cfg.embedding.configError) {
    api.logger.error(`${TAG} [EMBEDDING CONFIG ERROR] ${cfg.embedding.configError}`);
  }

  // Resolve plugin data directory via runtime API (avoid importing internal paths directly)
  const pluginDataDir = path.join(api.runtime.state.resolveStateDir(), "memory-tdai");
  initDataDirectories(pluginDataDir);
  api.logger.info(`${TAG} Data dir: ${pluginDataDir} (all subdirectories initialized)`);

  // Unified session/agent filter: combines internal-session detection + user-configured excludeAgents
  const sessionFilter = new SessionFilter(cfg.capture.excludeAgents);
  if (cfg.capture.excludeAgents.length > 0) {
    api.logger.info(`${TAG} Agent exclude patterns: ${cfg.capture.excludeAgents.join(", ")}`);
  }

  // Daily local JSONL cleaner (L0/L1), enabled only when retentionDays is configured.
  let memoryCleaner: LocalMemoryCleaner | undefined;
  if (cfg.memoryCleanup.enabled && cfg.memoryCleanup.retentionDays != null) {
    if (!sharedMemoryCleaner) {
      sharedMemoryCleaner = new LocalMemoryCleaner({
        baseDir: pluginDataDir,
        retentionDays: cfg.memoryCleanup.retentionDays,
        cleanTime: cfg.memoryCleanup.cleanTime,
        logger: api.logger,
      });
      sharedMemoryCleaner.start();
      api.logger.info(`${TAG} Memory cleaner started (singleton)`);
    } else {
      api.logger.info(`${TAG} Memory cleaner already started in this process, reusing existing instance`);
    }
    memoryCleaner = sharedMemoryCleaner;
  } else {
    api.logger.info(`${TAG} Memory cleaner disabled (retentionDays not configured)`);
  }

  // Hardcoded actor ID (legacy, to be removed)
  const ACTOR_ID = "default_user";

  const resolveSessionKey = (sessionKey?: string): string | undefined => {
    if (sessionKey) return sessionKey;
    api.logger.warn(`${TAG} sessionKey is empty, skipping capture/recall to avoid unstable fallback key`);
    return undefined;
  };

  // ============================
  // Tool registration
  // ============================

  // Shared references for tools (populated when extraction scheduler creates them)
  let sharedVectorStore: VectorStore | undefined;
  let sharedEmbeddingService: EmbeddingService | undefined;

  /**
   * Whether the local embedding service warmup has been triggered at least once.
   * Tracked separately from schedulerStarted because warmup should also
   * be triggered from before_prompt_build (recall), not only agent_end.
   */
  let embeddingWarmupTriggered = false;

  /**
   * Trigger local embedding model warmup (download + load) on first use.
   * Safe to call multiple times — delegates idempotency to startWarmup() itself.
   *
   * IMPORTANT: If a previous warmup attempt FAILED (e.g. model download
   * network error), this will re-trigger startWarmup() so the service can
   * retry. startWarmup() internally checks its state machine:
   * - "ready" / "initializing" → no-op (already done or in progress)
   * - "idle" / "failed" → starts a new initialization attempt
   *
   * This avoids triggering model download during short-lived CLI commands
   * like `gateway stop` or `agents list` (warmup is still deferred until
   * the first real conversation).
   */
  const ensureEmbeddingWarmup = (): void => {
    if (!sharedEmbeddingService) return;

    if (!embeddingWarmupTriggered) {
      embeddingWarmupTriggered = true;
      api.logger.debug?.(`${TAG} Triggering lazy embedding warmup on first conversation`);
      sharedEmbeddingService.startWarmup();
      return;
    }

    // After first trigger: re-invoke startWarmup() only if the service
    // is not yet ready (covers the "failed" → retry path).
    // startWarmup() is idempotent for "ready" and "initializing" states.
    if (!sharedEmbeddingService.isReady()) {
      api.logger.debug?.(`${TAG} Embedding not ready, re-triggering warmup (retry)`);
      sharedEmbeddingService.startWarmup();
    }
  };

  // tdai_memory_search — Agent-callable L1 memory search tool
  api.registerTool(
    {
      name: "tdai_memory_search",
      label: "Memory Search",
      description:
        "Search through the user's long-term memories. Use this when you need to recall specific information about the user's preferences, past events, instructions, or context from previous conversations. Returns relevant memory records ranked by relevance.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search query describing what you want to recall about the user",
          },
          limit: {
            type: "number",
            description: "Maximum number of results to return (default: 5, max: 20)",
          },
          type: {
            type: "string",
            enum: ["persona", "episodic", "instruction"],
            description: "Optional filter by memory type: persona (identity/preferences), episodic (events/activities), instruction (user rules/commands)",
          },
          scene: {
            type: "string",
            description: "Optional filter by scene name",
          },
        },
        required: ["query"],
      },
      async execute(_toolCallId: string, params: Record<string, unknown>) {
        const startMs = Date.now();
        const query = String(params.query ?? "");
        const limit = Math.min(Math.max(Number(params.limit) || 5, 1), 20);
        const typeFilter = typeof params.type === "string" ? params.type : undefined;
        const sceneFilter = typeof params.scene === "string" ? params.scene : undefined;

        api.logger.debug?.(
          `${TAG} [tool] tdai_memory_search called: ` +
          `query="${query.length > 80 ? query.slice(0, 80) + "…" : query}", ` +
          `limit=${limit}, type=${typeFilter ?? "(all)"}, scene=${sceneFilter ?? "(all)"}`,
        );

        try {
          const result = await executeMemorySearch({
            query,
            limit,
            type: typeFilter,
            scene: sceneFilter,
            vectorStore: sharedVectorStore,
            embeddingService: sharedEmbeddingService,
            logger: api.logger,
          });

          const elapsedMs = Date.now() - startMs;
          const responseText = formatSearchResponse(result);
          api.logger.debug?.(
            `${TAG} [tool] tdai_memory_search completed (${elapsedMs}ms): ` +
            `total=${result.total}, strategy=${result.strategy}, ` +
            `responseLength=${responseText.length} chars`,
          );
          return {
            content: [{ type: "text" as const, text: responseText }],
            details: { count: result.total, strategy: result.strategy },
          };
        } catch (err) {
          const elapsedMs = Date.now() - startMs;
          const errMsg = err instanceof Error ? err.message : String(err);
          api.logger.error(`${TAG} [tool] tdai_memory_search failed (${elapsedMs}ms): ${errMsg}`);
          return {
            content: [{ type: "text" as const, text: `Memory search failed: ${errMsg}` }],
            details: { error: errMsg },
          };
        }
      },
    },
    { name: "tdai_memory_search" },
  );

  // tdai_conversation_search — Agent-callable L0 conversation search tool
  api.registerTool(
    {
      name: "tdai_conversation_search",
      label: "Conversation Search",
      description:
        "Search through past conversation history (raw dialogue records). " +
        "Use this when tdai_memory_search (structured memories) doesn't have the information you need, " +
        "or when you want to find specific past conversations, dialogue context, or exact words " +
        "the user said before. Returns relevant individual messages ranked by relevance.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search query describing what conversation content you want to find",
          },
          limit: {
            type: "number",
            description: "Maximum number of messages to return (default: 5, max: 20)",
          },
          session_key: {
            type: "string",
            description: "Optional: filter results to a specific session",
          },
        },
        required: ["query"],
      },
      async execute(_toolCallId: string, params: Record<string, unknown>) {
        const startMs = Date.now();
        const query = String(params.query ?? "");
        const limit = Math.min(Math.max(Number(params.limit) || 5, 1), 20);
        const sessionKeyFilter = typeof params.session_key === "string" ? params.session_key : undefined;

        api.logger.debug?.(
          `${TAG} [tool] tdai_conversation_search called: ` +
          `query="${query.length > 80 ? query.slice(0, 80) + "…" : query}", ` +
          `limit=${limit}, session_key=${sessionKeyFilter ?? "(all)"}`,
        );

        try {
          const result = await executeConversationSearch({
            query,
            limit,
            sessionKey: sessionKeyFilter,
            vectorStore: sharedVectorStore,
            embeddingService: sharedEmbeddingService,
            logger: api.logger,
          });

          const elapsedMs = Date.now() - startMs;
          const responseText = formatConversationSearchResponse(result);
          api.logger.debug?.(
            `${TAG} [tool] tdai_conversation_search completed (${elapsedMs}ms): ` +
            `total=${result.total}, responseLength=${responseText.length} chars`,
          );
          return {
            content: [{ type: "text" as const, text: responseText }],
            details: { count: result.total },
          };
        } catch (err) {
          const elapsedMs = Date.now() - startMs;
          const errMsg = err instanceof Error ? err.message : String(err);
          api.logger.error(`${TAG} [tool] tdai_conversation_search failed (${elapsedMs}ms): ${errMsg}`);
          return {
            content: [{ type: "text" as const, text: `Conversation search failed: ${errMsg}` }],
            details: { error: errMsg },
          };
        }
      },
    },
    { name: "tdai_conversation_search" },
  );

  // ============================
  // Lifecycle hooks
  // ============================

  // Before prompt build: auto-recall relevant memories
  // (migrated from legacy before_agent_start to before_prompt_build so that
  //  event.messages is guaranteed to be available — session is already loaded)
  if (cfg.recall.enabled) {
    api.logger.info(`${TAG} Registering before_prompt_build hook (auto-recall)`);
    api.on("before_prompt_build", async (event, ctx) => {
      const startMs = Date.now();
      api.logger.debug?.(`${TAG} [before_prompt_build] Hook triggered`);

      const sessionKey = ctx.sessionKey;

      if (sessionFilter.shouldSkipCtx(ctx)) {
        api.logger.debug?.(`${TAG} [before_prompt_build] Skipping filtered session`);
        return;
      }

      // Trigger embedding warmup on first real conversation (lazy init).
      // This is the earliest point where a real user message arrives,
      // so we start the model download here rather than in register()
      // to avoid triggering it during short-lived CLI commands.
      ensureEmbeddingWarmup();

      // Cache original user prompt for agent_end
      const rawPrompt = event.prompt;
      const messages = Array.isArray(event.messages) ? event.messages : undefined;
      if (sessionKey && rawPrompt) {
        const messageCount = messages?.length ?? 0;
        pendingOriginalPrompts.set(sessionKey, { text: rawPrompt, ts: Date.now(), messageCount });
        api.logger.debug?.(`${TAG} [before_prompt_build] Cached original prompt (${rawPrompt.length} chars, msgCount=${messageCount})`);
      }
      sweepStalePromptCache();

      const userText = rawPrompt;
      api.logger.debug?.(`${TAG} [before_prompt_build] userText length: ${userText?.length}`);
      if (!userText) {
        api.logger.debug?.(`${TAG} [before_prompt_build] No user text found, skipping recall`);
        return;
      }

      // 执行上下文压缩 (在 recall 之前)
      try {
        const compressionResult = await executeContextCompression(event, cfg, api.logger);
        if (compressionResult?.compressed) {
          api.logger.info(
            `${TAG} [before_prompt_build] Context compressed: ` +
            `${compressionResult.originalTokens} → ${compressionResult.compressedTokens} tokens`
          );
        }
      } catch (compressErr) {
        api.logger.warn?.(`${TAG} [before_prompt_build] Compression failed: ${compressErr instanceof Error ? compressErr.message : String(compressErr)}`);
      }

      // 执行任务编排（复杂任务自动触发）
      // 已弃用：TaskOrchestrator 导致额外模型调用与延迟，默认关闭
      // [P1-2] 惰性加载：默认零开销（不 import、不执行）；仅当显式启用
      // (env TDAI_ORCHESTRATOR_ENABLED=true) 时才动态加载编排模块
      const orchestratorEnabled = process.env.TDAI_ORCHESTRATOR_ENABLED === 'true';
      if (orchestratorEnabled) {
        try {
          const { executeTaskOrchestration, DEFAULT_ORCHESTRATOR_CONFIG, DEFAULT_SCHEDULER_CONFIG } =
            await import("./src/hooks/task-orchestrator-hook-fixed.js");
          const orchestratorConfig = {
            ...DEFAULT_ORCHESTRATOR_CONFIG,
            ...DEFAULT_SCHEDULER_CONFIG,
            llm: {
              model: process.env.LLM_MODEL || 'tc-code-latest',
              temperature: 0.3
            },
            enabled: true
          };
          // Fallback: 使用 agents.defaults.model 覆盖 TaskOrchestrator 模型
          // 环境变量 LLM_MODEL=tc-code-latest 不是有效模型，始终 fallback
          const defaultModel = resolveModelFromMainConfig(api.config);
          if (defaultModel) {
            const ref = `${defaultModel.provider}/${defaultModel.model}`;
            orchestratorConfig.llm.model = ref;
            api.logger.info(`${TAG} [TaskOrchestrator] model: fallback to agents.defaults.model (${ref})`);
          }
          const orchResult = await executeTaskOrchestration(event, orchestratorConfig, api.logger);

          if (orchResult.orchestrated) {
            // 编排完成，注入结果并跳过后续流程
            api.logger.info(
              `${TAG} [before_prompt_build] Task orchestrated: ${orchResult.metadata?.steps} steps in ${orchResult.metadata?.duration}ms`
            );

            // 将执行结果注入到 event 中
            event.orchestratedResult = orchResult.result;
            event._orchestrationExecutionResults = orchResult.metadata;
            event._orchestrationMetadata = orchResult.metadata;
            event._skipAutoRecall = true; // 标记跳过 auto-recall

            // 直接返回编排结果，跳过正常流程
            return {
              appendSystemContext: `\n\n## 任务执行结果\n\n${orchResult.result}`,
              skipNormalFlow: true
            };
          }
        } catch (orchErr) {
          api.logger.warn?.(`${TAG} [before_prompt_build] Orchestration failed: ${orchErr instanceof Error ? orchErr.message : String(orchErr)}`);
          // 编排失败不影响正常流程，继续执行 auto-recall
        }
      }

      const resolvedSessionKey = resolveSessionKey(sessionKey);
      if (!resolvedSessionKey) {
        return;
      }

      try {
        const result = await performAutoRecall({
          userText,
          actorId: resolveAgentId(resolvedSessionKey),
          sessionKey: resolvedSessionKey,
          cfg,
          pluginDataDir,
          logger: api.logger,
          vectorStore: sharedVectorStore,
          embeddingService: sharedEmbeddingService,
        });
        const elapsedMs = Date.now() - startMs;
        if (result?.appendSystemContext) {
          api.logger.info(
            `${TAG} [before_prompt_build] Recall complete (${elapsedMs}ms), ` +
            `appendSystemContext=${result.appendSystemContext.length} chars`,
          );
        } else {
          api.logger.info(`${TAG} [before_prompt_build] Recall complete (${elapsedMs}ms), no context to inject`);
        }
        return result;
      } catch (err) {
        const elapsedMs = Date.now() - startMs;
        api.logger.error(`${TAG} [before_prompt_build] Auto-recall failed after ${elapsedMs}ms: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
      }
    });
  }

  // After agent end: auto-capture + L0 record + L1/L2/L3 schedule
  if (cfg.capture.enabled) {
    // ============================
    // Create the MemoryPipelineManager (L1→L2→L3 architecture)
    // ============================
    let scheduler: MemoryPipelineManager | undefined;

    // ============================
    // Lazy scheduler startup (Solution C):
    // Defer scheduler.start() until the first agent_end event. This way,
    // short-lived CLI management commands (agents add/list/delete, etc.)
    // never start the scheduler, never recover pending sessions, and
    // therefore never trigger the L1→L2→L3 flush chain on destroy().
    // ============================
    let schedulerStarted = false;

    /**
     * Lazily start the scheduler on first conversation.
     * Reads checkpoint, restores session states, and pre-warms the
     * embedded agent. Subsequent calls are no-ops.
     * No-op when scheduler is undefined (extraction disabled).
     */
    const ensureSchedulerStarted = async (): Promise<void> => {
      if (schedulerStarted || !scheduler) return;
      schedulerStarted = true;

      // Trigger embedding warmup alongside scheduler start — both are
      // deferred until the first real conversation to avoid downloading
      // models during short-lived CLI commands.
      ensureEmbeddingWarmup();

      try {
        const initCheckpoint = new CheckpointManager(pluginDataDir, api.logger);
        const cp = await initCheckpoint.read();
        scheduler.start(initCheckpoint.getAllPipelineStates(cp));
        api.logger.info(
          `${TAG} Scheduler lazy-started on first agent_end ` +
          `(everyN=${cfg.pipeline.everyNConversations}, ` +
          `l1Idle=${cfg.pipeline.l1IdleTimeoutSeconds}s, ` +
          `l2DelayAfterL1=${cfg.pipeline.l2DelayAfterL1Seconds}s, ` +
          `l2MinInterval=${cfg.pipeline.l2MinIntervalSeconds}s, ` +
          `l2MaxInterval=${cfg.pipeline.l2MaxIntervalSeconds}s, ` +
          `sessionActiveWindow=${cfg.pipeline.sessionActiveWindowHours}h)`,
        );
      } catch (err) {
        api.logger.error(
          `${TAG} Failed to restore checkpoint for scheduler: ${err instanceof Error ? err.message : String(err)}`,
        );
        // Start with empty state as fallback
        scheduler.start({});
      }

      // Pre-warm the embedded agent import so the first extraction run doesn't
      // pay the cold-start cost (~35s jiti compile → <50ms with dist/ path).
      prewarmEmbeddedAgent(api.logger);
    };

    if (cfg.extraction.enabled) {
      // === Initialize VectorStore (always) + EmbeddingService (only when embedding enabled) ===
      let vectorStore: VectorStore | undefined;
      let embeddingService: EmbeddingService | undefined;

      // 资源单例：内核多轮 register（fresh registry）会反复进入此分支。若每轮都
      // new VectorStore + init，当某轮 pluginConfig 缺省、embedding 被误判为 local
      // 时，会触发 provider 震荡、反复 drop/rebuild 向量表。已有单例则直接复用。
      if (moduleVectorStore && moduleEmbeddingService) {
        vectorStore = moduleVectorStore;
        embeddingService = moduleEmbeddingService;
      } else {

      // VectorStore is always created as the metadata store for L0/L1 records.
      // It works as a pure SQLite store even without embedding — keyword search,
      // L0/L1 reads, and pipeline queries all use structured SQL, not vectors.
      try {
        const dims = cfg.embedding.dimensions; // 0 when provider="none" → vec0 tables deferred
        const dbPath = path.join(pluginDataDir, "vectors.db");
        vectorStore = new VectorStore(dbPath, dims, api.logger);

        // Create EmbeddingService only when embedding is enabled (remote provider configured)
        if (cfg.embedding.enabled) {
          try {
            // 方案 C (2026-09-03): 单例创建时强制优先 remote——
            // 若 cfg 退化为 local 但主配置有远程 doubao，纠正为 remote，防单例锁死 512。
            const mainEmbed = (api.config as Record<string, any> | undefined)
              ?.plugins?.entries?.["memory-tdai"]?.config?.embedding;
            const cfgRemote = cfg.embedding.provider !== "local" && cfg.embedding.apiKey;
            const mainRemote = !!mainEmbed && mainEmbed.provider !== "local" && mainEmbed.apiKey;
            if (cfgRemote || mainRemote) {
              const remote = cfgRemote ? cfg.embedding : mainEmbed;
              // Remote embedding provider (OpenAI-compatible API: OpenAI, Azure, self-hosted, etc.)
              embeddingService = createEmbeddingService({
                provider: remote.provider,
                baseUrl: remote.baseUrl,
                apiKey: remote.apiKey,
                model: remote.model,
                dimensions: remote.dimensions,
              }, api.logger);
              if (!cfgRemote) {
                api.logger.info(`${TAG} [embedding] cfg 退化 local，已按主配置纠正为 remote(${remote.model})`);
              }
            } else {
              // Local provider (node-llama-cpp) — preserved internally but not reachable from user config
              embeddingService = createEmbeddingService({
                provider: "local",
                modelPath: cfg.embedding.model || undefined,
                modelCacheDir: cfg.embedding.modelCacheDir,
              }, api.logger);
            }
          } catch (err) {
            api.logger.warn(
              `${TAG} EmbeddingService init failed, continuing with keyword-only mode: ${err instanceof Error ? err.message : String(err)}`,
            );
            embeddingService = undefined;
          }
        } else {
          api.logger.info(`${TAG} Embedding disabled by config, VectorStore will serve as metadata-only store`);
        }

        // Init VectorStore with provider info (undefined when no embedding → skips provider change detection)
        const providerInfo = embeddingService?.getProviderInfo();
        const initResult = vectorStore.init(providerInfo);

        // If VectorStore entered degraded mode (e.g. sqlite-vec load failed),
        // treat it as unavailable and fall back to keyword-only mode.
        if (vectorStore.isDegraded()) {
          api.logger.warn(
            `${TAG} VectorStore is in degraded mode, falling back to keyword dedup`,
          );
          vectorStore = undefined;
          embeddingService = undefined;
        } else {
          api.logger.info(
            `${TAG} VectorStore initialized: ${dbPath} (${dims}D, provider=${cfg.embedding.provider})`,
          );

          // If embedding provider/model/dimensions changed, re-embed all existing texts
          if (initResult.needsReindex && embeddingService) {
            const svc = embeddingService; // capture for async closure
            const vs = vectorStore;       // capture for async closure
            api.logger.info(
              `${TAG} Embedding config changed (${initResult.reason}). ` +
              `Starting background re-embed of all stored texts...`,
            );
            // Run re-embed asynchronously so it doesn't block plugin startup
            vs.reindexAll(
              (text) => svc.embed(text),
              (done, total, layer) => {
                if (done === total || done % 50 === 0) {
                  api.logger.debug?.(`${TAG} Re-embed progress: ${layer} ${done}/${total}`);
                }
              },
            ).then(({ l1Count, l0Count }) => {
              api.logger.info(
                `${TAG} Re-embed complete: L1=${l1Count} records, L0=${l0Count} messages`,
              );
            }).catch((err) => {
              api.logger.error(
                `${TAG} Re-embed failed (non-fatal): ${err instanceof Error ? err.message : String(err)}`,
              );
            });
          }
        }
      } catch (err) {
        api.logger.warn(
          `${TAG} VectorStore init failed; vector/FTS recall and dedup conflict detection will be unavailable: ${err instanceof Error ? err.message : String(err)}`,
        );
        vectorStore = undefined;
        embeddingService = undefined;
      }

      // Share vectorStore/embeddingService with tdai_memory_search tool
      moduleVectorStore = vectorStore;
      moduleEmbeddingService = embeddingService;
      }

      sharedVectorStore = vectorStore;
      sharedEmbeddingService = embeddingService;

      memoryCleaner?.setVectorStore(vectorStore);

      // === Create pipeline manager ===
      scheduler = new MemoryPipelineManager(
        {
          everyNConversations: cfg.pipeline.everyNConversations,
          enableWarmup: cfg.pipeline.enableWarmup,
          l1: { idleTimeoutSeconds: cfg.pipeline.l1IdleTimeoutSeconds },
          l2: {
            delayAfterL1Seconds: cfg.pipeline.l2DelayAfterL1Seconds,
            minIntervalSeconds: cfg.pipeline.l2MinIntervalSeconds,
            maxIntervalSeconds: cfg.pipeline.l2MaxIntervalSeconds,
            sessionActiveWindowHours: cfg.pipeline.sessionActiveWindowHours,
          },
        },
        api.logger,
        sessionFilter,
      );

      // L1 runner: read L0 from DB (primary) or JSONL (fallback) → local LLM extraction → L1 JSONL + VectorStore
      scheduler.setL1Runner(async ({ sessionKey }) => {
      // L1 reads L0 data from VectorStore DB (primary, indexed query).
      // Fallback: read from L0 JSONL files when VectorStore is unavailable.
        if (!api.config) {
          api.logger.debug?.(`${TAG} [pipeline-l1] No OpenClaw config, skipping L1 extraction`);
          return { processedCount: 0 };
        }

        const checkpoint = new CheckpointManager(pluginDataDir, api.logger);
        const cp = await checkpoint.read();
        const runnerState = checkpoint.getRunnerState(cp, sessionKey);

        api.logger.info(
          `${TAG} [pipeline-l1] Session ${sessionKey}: ` +
          `l1_cursor=${runnerState.last_l1_cursor || "(start)"}`,
        );

        try {
          // Read L0 messages since last L1 cursor, grouped by sessionId.
          // Within the same sessionKey, different sessionIds represent different
          // conversation instances (e.g. after /reset). Each group is extracted
          // independently so its sessionId is correctly associated with L1 records.
          //
          // Primary path: read from VectorStore DB (indexed query, fast).
          // Fallback: read from L0 JSONL files (scan + parse, slower).
          let groups: Array<{ sessionId: string; messages: ConversationMessage[] }>;

          if (vectorStore && !vectorStore.isDegraded()) {
            // DB path: fast indexed query
            // NOTE: When last_l1_cursor is 0 (first L1 run), we pass undefined
            // to query all messages — but only those captured AFTER plugin start
            // (L0 capture uses pluginStartTimestamp as floor, so DB won't contain
            // pre-existing messages). This is safe because auto-capture already
            // filters out messages older than pluginStartTimestamp.
            const l1Cursor = runnerState.last_l1_cursor > 0
              ? runnerState.last_l1_cursor
              : undefined;
            const dbGroups = vectorStore.queryL0GroupedBySessionId(
              sessionKey,
              l1Cursor,
            );
            // Cast role from string to "user" | "assistant" (DB stores as string)
            groups = dbGroups.map((g) => ({
              sessionId: g.sessionId,
              messages: g.messages.map((m) => ({
                id: m.id,
                role: m.role as "user" | "assistant",
                content: m.content,
                timestamp: m.timestamp,
              })),
            }));
            api.logger.debug?.(
              `${TAG} [pipeline-l1] L0 data source: VectorStore DB`,
            );
          } else {
            // Fallback: JSONL files
            api.logger.debug?.(
              `${TAG} [pipeline-l1] L0 data source: JSONL files (VectorStore unavailable)`,
            );
            const jsonlGroups = await readConversationMessagesGroupedBySessionId(
              sessionKey,
              pluginDataDir,
              runnerState.last_l1_cursor || undefined,
              api.logger,
              50, // Match DB path limit (queryL0ForL1 default)
            );
            // Convert SessionIdMessageGroup[] to the same shape
            groups = jsonlGroups.map((g) => ({
              sessionId: g.sessionId,
              messages: g.messages,
            }));
          }

          if (groups.length === 0) {
            api.logger.debug?.(`${TAG} [pipeline-l1] No new L0 messages for session ${sessionKey}`);
            return { processedCount: 0 };
          }

          const totalMessages = groups.reduce((sum, g) => sum + g.messages.length, 0);
          api.logger.info(
            `${TAG} [pipeline-l1] Processing ${totalMessages} L0 messages across ${groups.length} sessionId group(s) for session ${sessionKey}`,
          );

          let totalExtracted = 0;
          let totalStored = 0;
          let lastSceneName: string | undefined;
          let maxTimestamp = 0;

          // v4: 获取候选议题和最新 QA ID
          let candidateTopics: Array<{ topic_id: number; topic_name: string; status: string }> = [];
          let recentQAIds: string[] = [];
          try {
            if (vectorStore?.db) {
              candidateTopics = getCandidateTopics(vectorStore.db, 20, api.logger);
              // 获取最新 2 条 QA ID（用于 evidence_qa_ids 关联）
              const qaRows = vectorStore.db.prepare(
                "SELECT qa_id FROM qa_pairs ORDER BY a_timestamp DESC LIMIT 2"
              ).all() as Array<{ qa_id: string }>;
              recentQAIds = qaRows.map((r: { qa_id: string }) => r.qa_id);
              api.logger.debug?.(`${TAG} [pipeline-l1] v4: ${candidateTopics.length} candidate topics, ${recentQAIds.length} recent QA IDs`);
            }
          } catch (err) {
            api.logger.debug?.(`${TAG} [pipeline-l1] v4: Failed to get candidate topics/QA: ${err instanceof Error ? err.message : String(err)}`);
          }

          for (const group of groups) {
            api.logger.debug?.(
              `${TAG} [pipeline-l1] Group sessionId=${group.sessionId || "(empty)"}: ${group.messages.length} messages`,
            );

            const l1Result = await extractL1Memories({
              messages: group.messages,
              sessionKey,
              sessionId: group.sessionId,
              baseDir: pluginDataDir,
              config: api.config,
              options: {
                enableDedup: cfg.extraction.enableDedup,
                maxMemoriesPerSession: cfg.extraction.maxMemoriesPerSession,
                model: cfg.extraction.model,
                previousSceneName: lastSceneName ?? (runnerState.last_scene_name || undefined),
                vectorStore,
                embeddingService,
                conflictRecallTopK: cfg.embedding.conflictRecallTopK,
                // v4 新增参数
                recentQAIds,
                candidateTopics,
              },
              logger: api.logger,
            });

            // v4: 处理议题创建/更新
            if (l1Result.records.length > 0 && vectorStore?.db) {
              try {
                const topicResults = processExtractionTopics(
                  vectorStore.db,
                  l1Result.records.map((r) => ({
                    record_id: r.id,
                    content: r.content,
                    type: r.type,
                    topic_id: r.topic_id,
                    topic_name: undefined, // 提取时已处理
                    status: r.status,
                    supersedes_topic_version: null,
                    superseded_reason: r.superseded_reason,
                  })),
                  api.logger
                );

                // 更新 L1 记录的 topic_id、version、status、superseded_reason
                for (const tr of topicResults) {
                  if (tr.resolved_topic_id !== null) {
                    // 覆盖逻辑：先递增议题版本，再用新版本号写入记录
                    if (tr.should_increment_version) {
                      updateTopicStatus(vectorStore.db, tr.resolved_topic_id, tr.status, true, api.logger);
                    }
                    const version = getTopicVersion(vectorStore.db, tr.resolved_topic_id);
                    // 查找被覆盖记录的 superseded_reason
                    const supersededReason = l1Result.records.find(r => r.id === tr.record_id)?.superseded_reason ?? null;
                    vectorStore.db.prepare(
                      "UPDATE l1_records SET topic_id = ?, version = ?, status = ?, superseded_reason = ? WHERE record_id = ?"
                    ).run(tr.resolved_topic_id, version, tr.status, supersededReason, tr.record_id);
                  }
                }
              } catch (topicErr) {
                api.logger.debug?.(`${TAG} [pipeline-l1] v4: Topic processing failed: ${topicErr instanceof Error ? topicErr.message : String(topicErr)}`);
              }
            }

            totalExtracted += l1Result.extractedCount;
            totalStored += l1Result.storedCount;
            if (l1Result.lastSceneName) {
              lastSceneName = l1Result.lastSceneName;
            }

            const groupMaxTs = Math.max(...group.messages.map((m) => m.timestamp));
            maxTimestamp = Math.max(maxTimestamp, groupMaxTs);
          }

          // v4: 归档超过 10 天未更新的 stable 议题
          if (vectorStore?.db) {
            try {
              archiveStaleTopics(vectorStore.db, 10, api.logger);
            } catch (archiveErr) {
              api.logger.debug?.(`${TAG} [pipeline-l1] v4: Topic archiving failed: ${archiveErr instanceof Error ? archiveErr.message : String(archiveErr)}`);
            }
          }

          // Update checkpoint on disk — cursor is the global max timestamp across all groups
          await checkpoint.markL1ExtractionComplete(
            sessionKey,
            totalStored,
            maxTimestamp,
            lastSceneName,
          );

          api.logger.info(
            `${TAG} [pipeline-l1] L1 complete: extracted=${totalExtracted}, stored=${totalStored} (${groups.length} group(s))`,
          );

          return { processedCount: totalMessages };
        } catch (err) {
          api.logger.error(`${TAG} [pipeline-l1] L1 failed: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
          throw err; // rethrow so pipeline-manager can retry
        }
      });

      // Persister: saves pipeline session states to checkpoint
      scheduler.setPersister(async (states) => {
        const checkpoint = new CheckpointManager(pluginDataDir, api.logger);
        await checkpoint.mergePipelineStates(states);
      });

      // L2 runner: read L1 records (incremental) → SceneExtractor
      scheduler.setL2Runner(async (sessionKey: string, cursor?: string) => {
        try {
          return await runLocalL2Extraction(api, cfg, pluginDataDir, sessionKey, vectorStore, cursor);
        } catch (err) {
          api.logger.error(`${TAG} [pipeline-l2] L2 failed: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
          throw err; // rethrow so pipeline-manager can handle retry/fallback (consistent with L1 runner)
        }
      });

      // L3 runner: persona trigger + generation
      scheduler.setL3Runner(async () => {
        try {
          // L3 隔离（2026-09-04 D1/D2）：当前 L3 runner 处理主 agent(main) 的 persona；
          // 专家 agent 的 persona 生成在其落地后按 agentId 分组扩展（persona-generator 已支持 agentId）
          const trigger = new PersonaTrigger({
            dataDir: pluginDataDir,
            interval: cfg.persona.triggerEveryN,
            logger: api.logger,
            agentId: "main",
          });

          const { should, reason } = await trigger.shouldGenerate();
          if (!should) {
            api.logger.debug?.(`${TAG} [pipeline-l3] Persona generation not needed`);
            return;
          }

          if (!api.config) {
            api.logger.warn(`${TAG} [pipeline-l3] No OpenClaw config, skipping persona generation`);
            return;
          }

          api.logger.info(`${TAG} [pipeline-l3] Starting persona generation: ${reason}`);
          const generator = new PersonaGenerator({
            dataDir: pluginDataDir,
            config: api.config,
            model: cfg.persona.model,
            backupCount: cfg.persona.backupCount,
            logger: api.logger,
            agentId: "main",
          });
          const genResult = await generator.generate(reason);
          api.logger.info(`${TAG} [pipeline-l3] Persona generation ${genResult ? "succeeded" : "skipped (no changes)"}`);
        } catch (err) {
          api.logger.error(`${TAG} [pipeline-l3] Failed: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
        }
      });

      // Capture vectorStore reference for cleanup
      const vectorStoreRef = vectorStore;

      // Register a SINGLE gateway_stop hook for ordered shutdown.
      // Order: memoryCleaner → scheduler → vectorStore
      // (memoryCleaner may use VectorStore during cleanup, so it must stop first)
      api.on("gateway_stop", async () => {
        // 1. Stop the memory cleaner first (it may be running deleteL1ExpiredByUpdatedTime)
        if (memoryCleaner) {
          try {
            memoryCleaner.destroy();
            if (sharedMemoryCleaner === memoryCleaner) {
              sharedMemoryCleaner = undefined;
            }
            api.logger.info(`${TAG} [gateway_stop] Memory cleaner destroyed`);
          } catch (error) {
            api.logger.error(`${TAG} [gateway_stop] Error during memory cleaner destruction: ${error instanceof Error ? error.message : String(error)}`);
          }
        }

        // 2. Destroy scheduler (flushes pending L1/L2/L3 work)
        if (scheduler && schedulerStarted) {
          api.logger.info(`${TAG} [gateway_stop] Destroying scheduler...`);
          await scheduler.destroy();
          api.logger.info(`${TAG} [gateway_stop] Scheduler destroyed`);
        } else {
          api.logger.info(`${TAG} [gateway_stop] Scheduler was never started, skipping destroy`);
        }

        // 3. Close VectorStore last (after all consumers are done)
        if (vectorStoreRef) {
          api.logger.info(`${TAG} [gateway_stop] Closing VectorStore`);
          vectorStoreRef.close();
        }

        // 4. Release embedding service resources (model memory, GPU, etc.)
        if (embeddingService?.close) {
          try {
            api.logger.info(`${TAG} [gateway_stop] Closing EmbeddingService`);
            await embeddingService.close();
          } catch (err) {
            api.logger.warn(`${TAG} [gateway_stop] Error closing EmbeddingService: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      });
    }

    api.logger.info(`${TAG} Registering agent_end hook (auto-capture)`);
    api.on("agent_end", async (event, ctx) => {
      const startMs = Date.now();
      api.logger.debug?.(`${TAG} [agent_end] Hook triggered`);

      const e = event as Record<string, unknown>;
      if (!e.success) {
        api.logger.info(`${TAG} [agent_end] Agent did not succeed, skipping capture`);
        return;
      }

      const sessionKey = ctx.sessionKey;
      const sessionId = ctx.sessionId;

      if (sessionFilter.shouldSkipCtx(ctx)) {
        api.logger.debug?.(`${TAG} [agent_end] Skipping filtered session`);
        return;
      }

      const messages = (e.messages as unknown[]) ?? [];
      const resolvedSessionKey = resolveSessionKey(sessionKey);
      if (!resolvedSessionKey) {
        return;
      }

      // Retrieve cached original prompt (don't delete — retry may trigger multiple agent_end;
      // stale entries are swept by TTL in before_prompt_build)
      const cachedPrompt = sessionKey ? pendingOriginalPrompts.get(sessionKey) : undefined;
      const originalUserText = cachedPrompt?.text;
      const originalUserMessageCount = cachedPrompt?.messageCount;

      try {
        // Lazy-start the scheduler on first real conversation (Solution C).
        // This is a no-op after the first call.
        await ensureSchedulerStarted();

        const captureResult = await performAutoCapture({
          messages,
          sessionKey: resolvedSessionKey,
          sessionId: sessionId || undefined,
          cfg,
          pluginDataDir,
          logger: api.logger,
          scheduler,
          originalUserText,
          originalUserMessageCount,
          pluginStartTimestamp,
          vectorStore: sharedVectorStore,
          embeddingService: sharedEmbeddingService,
        });
        const captureMs = Date.now() - startMs;
        api.logger.info(
          `${TAG} [agent_end] Auto-capture complete (${captureMs}ms), ` +
          `l0Recorded=${captureResult.l0RecordedCount}, ` +
          `schedulerNotified=${captureResult.schedulerNotified}`,
        );
      } catch (err) {
        const elapsedMs = Date.now() - startMs;
        api.logger.error(`${TAG} [agent_end] Auto-capture failed after ${elapsedMs}ms: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
      }
    });
  } else {
    api.logger.info(`${TAG} Auto-capture disabled`);
  }

  // memoryCleaner gateway_stop is handled in the unified handler above (inside extraction.enabled block).
  // For the case where capture is enabled but extraction is disabled, register cleanup separately.
  if (memoryCleaner && !cfg.extraction.enabled) {
    api.on("gateway_stop", async () => {
      try {
        memoryCleaner?.destroy();
        if (sharedMemoryCleaner === memoryCleaner) {
          sharedMemoryCleaner = undefined;
        }
      } catch (error) {
        api.logger.error(`${TAG} [gateway_stop] Error during memory cleaner destruction: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  }

  api.logger.info(
    `${TAG} Plugin registration complete (v3). ` +
    `startTimestamp=${pluginStartTimestamp} (${new Date(pluginStartTimestamp).toISOString()})`,
  );
}

// ============================
// L2 extraction implementations
// ============================

/**
 * 从 sessionKey 解析 agentId（2026-09-04 D1/D2 记忆隔离改造）
 * - sessionKey 格式: agent:<agentId>:<channel>:<user> → agentId
 * - 专家会话 agent:main:expert:<expertId>:... → 也解析为 main？
 *   不：专家会话应使用独立 agent（agents.list 注册），sessionKey 形如 agent:<expertAgentId>:...
 *   若沿用 main agent 内的专家子会话，则需通过 expert:<expertId> 段识别。
 * 规则：优先取 agent:<X> 的 X；无 agent: 前缀时取第一段；default 回退 "main"
 *
 * 2026-09-29 修复：本函数原定义于 register() 闭包内，而 runLocalL2Extraction()
 * 为模块级顶层函数，闭包外引用闭包内函数抛 ReferenceError（workbench 会话
 * agent:main:workbench:* 触发 L2 管线时崩溃）。已提升到模块顶层，闭包内定义删除。
 */
function resolveAgentId(sessionKey?: string): string {
  if (!sessionKey) return "main";
  // agent:<agentId>:<...> — OpenClaw 独立 agent 会话
  const m = sessionKey.match(/^agent:([^:]+):/);
  if (m) return m[1];
  // expert:<expertId>:<task> — 工作台专家子会话（D5 协作协议）
  const m2 = sessionKey.match(/^expert:([^:]+):/);
  if (m2) return m2[1];
  // 兜底：取第一段
  const m3 = sessionKey.match(/^([^:]+):/);
  return m3 ? m3[1] : "main";
}

/**
 * Local L2 extraction: read L1 records → SceneExtractor.
 *
 * Uses **incremental** reads when VectorStore is available:
 *   1. Receive the pipeline cursor (`last_extraction_updated_time`) from pipeline-manager
 *   2. Query only L1 records updated AFTER that cursor via `queryMemoryRecords`
 *   3. Return the latest `updatedAt` from the batch so pipeline-manager can advance the cursor
 *
 * Falls back to JSONL read (with client-side time filtering) when VectorStore is unavailable.
 */
async function runLocalL2Extraction(
  api: OpenClawPluginApi,
  cfg: MemoryTdaiConfig,
  pluginDataDir: string,
  sessionKey: string,
  vectorStore?: VectorStore,
  updatedAfter?: string,
): Promise<{ latestCursor?: string } | void> {
  api.logger.debug?.(
    `${TAG} [L2-local] session=${sessionKey}, updatedAfter=${updatedAfter ?? "(full)"}`,
  );

  let records: Array<{ content: string; created_at: string; id: string; updatedAt: string }>;

  // Prefer incremental SQLite query when VectorStore is available
  if (vectorStore && !vectorStore.isDegraded()) {
    const { queryMemoryRecords } = await import("./src/record/l1-reader.js");
    const memRecords = queryMemoryRecords(vectorStore, {
      sessionKey,
      updatedAfter,
    }, api.logger);

    if (memRecords.length === 0) {
      api.logger.debug?.(
        `${TAG} [L2-local] No new L1 records since cursor (session=${sessionKey}, updatedAfter=${updatedAfter ?? "(full)"}), skipping scene extraction`,
      );
      return;
    }

    api.logger.debug?.(
      `${TAG} [L2-local] Incremental query returned ${memRecords.length} record(s) (session=${sessionKey})`,
    );

    records = memRecords.map((r) => ({
      content: r.content,
      created_at: r.createdAt,
      id: r.id,
      updatedAt: r.updatedAt,
    }));
  } else {
    // Fallback: read JSONL files with client-side time filtering
    api.logger.debug?.(`${TAG} [L2-local] VectorStore unavailable, falling back to JSONL read`);
    const { readAllMemoryRecords } = await import("./src/record/l1-reader.js");
    let allRecords = await readAllMemoryRecords(pluginDataDir, api.logger);

    // Apply updatedAfter filter on JSONL records (same semantics as SQLite path)
    if (updatedAfter) {
      const beforeCount = allRecords.length;
      allRecords = allRecords.filter((r) => {
        const t = r.updatedAt || r.createdAt || "";
        return t > updatedAfter;
      });
      api.logger.debug?.(
        `${TAG} [L2-local] JSONL time filter: ${beforeCount} → ${allRecords.length} record(s) (updatedAfter=${updatedAfter})`,
      );
    }

    if (allRecords.length === 0) {
      api.logger.debug?.(`${TAG} [L2-local] No new L1 records found (JSONL fallback), skipping scene extraction`);
      return;
    }

    records = allRecords.map((r) => ({
      content: r.content,
      created_at: r.createdAt,
      id: r.id,
      updatedAt: r.updatedAt,
    }));
  }

  const extractor = new SceneExtractor({
    dataDir: pluginDataDir,
    config: api.config!,
    model: cfg.persona.model,
    maxScenes: cfg.persona.maxScenes,
    sceneBackupCount: cfg.persona.sceneBackupCount,
    logger: api.logger,
    // L2 隔离（2026-09-04 D1/D2）：按 sessionKey 解析 agentId，专家场景写 scene_blocks/<agentId>/
    agentId: resolveAgentId(sessionKey),
  });

  const memories = records.map((r) => ({
    content: r.content,
    created_at: r.created_at,
    id: r.id,
  }));

  // ── Checkpoint guard ──────────────────────────────────────────────
  // Snapshot critical counters BEFORE the LLM agent runs.
  // The LLM operates on checkpoint via raw file tools (write_to_file /
  // replace_in_file) which bypass CheckpointManager's file lock.
  // If the LLM accidentally overwrites the entire checkpoint (e.g. via
  // write_to_file), system-managed counters like scenes_processed and
  // memories_since_last_persona can be reset to stale values.
  // After extraction we detect and repair such corruption.
  const preCheckpoint = new CheckpointManager(pluginDataDir, api.logger);
  const preState = await preCheckpoint.read();
  const preScenesProcessed = preState.scenes_processed;
  const preMemoriesSince = preState.memories_since_last_persona;
  const preTotalProcessed = preState.total_processed;

  const extractResult = await extractor.extract(memories);
  if (extractResult.success && extractResult.memoriesProcessed > 0) {
    const checkpoint = new CheckpointManager(pluginDataDir, api.logger);

    // Detect and repair LLM-caused checkpoint corruption.
    // If the LLM wrote the entire checkpoint file (instead of using
    // replace_in_file on specific fields), system-managed counters may
    // have been overwritten with stale/zero values.
    const postState = await checkpoint.read();
    if (
      postState.scenes_processed < preScenesProcessed ||
      postState.total_processed < preTotalProcessed
    ) {
      api.logger.warn(
        `${TAG} [L2-local] ⚠️ Checkpoint corruption detected! ` +
        `scenes_processed: ${preScenesProcessed} → ${postState.scenes_processed}, ` +
        `total_processed: ${preTotalProcessed} → ${postState.total_processed}, ` +
        `memories_since: ${preMemoriesSince} → ${postState.memories_since_last_persona}. ` +
        `Repairing...`,
      );
      await checkpoint.write({
        ...postState,
        scenes_processed: Math.max(postState.scenes_processed, preScenesProcessed),
        total_processed: Math.max(postState.total_processed, preTotalProcessed),
        memories_since_last_persona: Math.max(postState.memories_since_last_persona, preMemoriesSince),
      });
      api.logger.info(`${TAG} [L2-local] Checkpoint repaired`);
    }

    await checkpoint.incrementScenesProcessed();

    // Return the max updatedAt from this batch as the new cursor
    const latestCursor = records.reduce((latest, r) => {
      return r.updatedAt > latest ? r.updatedAt : latest;
    }, "");

    api.logger.debug?.(
      `${TAG} [L2-local] Extraction complete: processed=${extractResult.memoriesProcessed}, latestCursor=${latestCursor}`,
    );

    return { latestCursor: latestCursor || undefined };
  }
}

// ============================
// Helpers
// ============================

