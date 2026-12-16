/**
 * Subagent Optimizer Plugin for OpenClaw
 *
 * Phase 1: Speculative execution + Heartbeat mechanism
 * Phase 2: AbortController + Error recovery
 * Phase 3: Fork cache (need API verification)
 *
 * Key features:
 * - Prevent duplicate registration (singleton pattern)
 * - Resource cleanup on gateway_stop
 * - Configurable via openclaw.json
 */

import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";
import type {
  PluginHookSubagentSpawningEvent,
  PluginHookSubagentSpawningResult,
  PluginHookSubagentSpawnedEvent,
  PluginHookSubagentEndedEvent,
  PluginHookBeforePromptBuildEvent,
  PluginHookBeforePromptBuildResult,
  PluginHookAgentEndEvent,
  PluginHookSessionEndEvent,
} from "openclaw/plugin-sdk/plugins/hooks";

const TAG = "[SubagentOptimizer]";

// ============================================
// ============================================

// ============================================
// 插件配置接口
// ============================================
interface SubagentOptimizerConfig {
  enabled: boolean;
  maxConcurrent: number;
  heartbeatIntervalSeconds: number;
  errorRecoveryEnabled: boolean;
  forkCacheEnabled: boolean;
}

// ============================================
// 运行时状态（需要及时释放）
// ============================================
interface SubagentState {
  sessionKey: string;
  runId: string;
  startTime: number;
  lastHeartbeat: number;
  status: "running" | "completed" | "error" | "timeout";
  contextPrefix?: string; // 用于 Fork 缓存
}

// 全局状态（必须在 gateway_stop 时清理）
let activeSubagents: Map<string, SubagentState> = new Map();
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let config: SubagentOptimizerConfig;

// ============================================
// 配置解析
// ============================================
function parseConfig(pluginConfig: unknown): SubagentOptimizerConfig {
  const cfg = (pluginConfig as Record<string, unknown>) || {};
  return {
    enabled: cfg.enabled !== false,
    maxConcurrent: typeof cfg.maxConcurrent === "number" ? cfg.maxConcurrent : 3,
    heartbeatIntervalSeconds:
      typeof cfg.heartbeatIntervalSeconds === "number"
        ? cfg.heartbeatIntervalSeconds
        : 30,
    errorRecoveryEnabled: cfg.errorRecoveryEnabled !== false,
    forkCacheEnabled: cfg.forkCacheEnabled !== false,
  };
}

// ============================================
// Phase 1: 抢跑并发控制
// ============================================
function canSpawnNewSubagent(): boolean {
  const running = Array.from(activeSubagents.values()).filter(
    (s) => s.status === "running"
  ).length;
  return running < config.maxConcurrent;
}

// ============================================
// Phase 1: 心跳机制
// ============================================
function startHeartbeatMonitor(api: OpenClawPluginApi): void {
  if (heartbeatTimer) {
    api.logger.warn(`${TAG} Heartbeat monitor already running, skipping`);
    return;
  }

  // 从 plugin config 获取 runTimeoutSeconds
  const cfg = (api.pluginConfig as Record<string, unknown>)?.config as Record<string, unknown> || {};
  const runTimeoutSeconds = typeof cfg.runTimeoutSeconds === 'number' ? cfg.runTimeoutSeconds : 600;

  heartbeatTimer = setInterval(() => {
    const now = Date.now();
    const heartbeatTimeoutMs = config.heartbeatIntervalSeconds * 1000 * 3; // 3倍心跳间隔视为超时
    const runTimeoutMs = runTimeoutSeconds * 1000;

    for (const [sessionKey, state] of activeSubagents) {
      if (state.status !== "running") continue;

      const runningTime = now - state.startTime;
      const heartbeatElapsed = now - state.lastHeartbeat;

      // 修复：如果运行时间超过 runTimeoutSeconds，可能是 subagent_ended 延迟触发
      // 不标记为 timeout，等待 OpenClaw 核心触发 ended 事件
      if (runningTime > runTimeoutMs) {
        api.logger.info(
          `${TAG} [heartbeat] Subagent ${sessionKey} running for ${Math.round(runningTime/1000)}s ` +
          `(exceeds runTimeout ${Math.round(runTimeoutMs/1000)}s), ` +
          `waiting for subagent_ended event`
        );
        continue; // 不标记为 timeout，继续等待
      }

      // 心跳超时检测
      if (heartbeatElapsed > heartbeatTimeoutMs) {
        api.logger.warn(
          `${TAG} [heartbeat] Subagent ${sessionKey} timeout (no heartbeat for ${heartbeatElapsed}ms)`
        );
        state.status = "timeout";
        // 注意：不主动 kill，由 OpenClaw 核心处理
      }
    }

    // 清理已完成的记录（保留最近 100 条）
    if (activeSubagents.size > 100) {
      const completedKeys: string[] = [];
      for (const [key, state] of activeSubagents) {
        if (state.status !== "running") {
          completedKeys.push(key);
        }
      }
      // 只保留最近 50 条完成记录
      const toRemove = completedKeys.slice(0, completedKeys.length - 50);
      for (const key of toRemove) {
        activeSubagents.delete(key);
      }
    }
  }, config.heartbeatIntervalSeconds * 1000);

  api.logger.info(
    `${TAG} [heartbeat] Monitor started (interval=${config.heartbeatIntervalSeconds}s)`
  );
}

function stopHeartbeatMonitor(api: OpenClawPluginApi): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    api.logger.info(`${TAG} [heartbeat] Monitor stopped`);
  }
}

// ============================================
// Phase 3: Fork 缓存（简化实现）
// ============================================
interface CacheEntry {
  prefixHash: string;
  timestamp: number;
  reused: boolean;
}

let forkCache: Map<string, CacheEntry> = new Map();

function computePrefixHash(messages: unknown[]): string {
  // 简化实现：只取前 2 条消息的 hash
  // 实际应该使用更精确的算法
  const prefix = JSON.stringify(messages.slice(0, 2));
  let hash = 0;
  for (let i = 0; i < prefix.length; i++) {
    const char = prefix.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return hash.toString(16);
}

// ============================================
// Hook Handlers
// ============================================

/**
 * subagent_spawning: 抢跑并发控制
 */
async function handleSubagentSpawning(
  event: PluginHookSubagentSpawningEvent,
  api: OpenClawPluginApi
): Promise<PluginHookSubagentSpawningResult> {
  // 检查并发限制
  if (!canSpawnNewSubagent()) {
    api.logger.warn(
      `${TAG} [spawning] Max concurrent subagents reached (${config.maxConcurrent}), rejecting`
    );
    return {
      status: "error",
      error: `Max concurrent subagents (${config.maxConcurrent}) reached`,
    };
  }

  // 记录启动信息
  const { childSessionKey, requesterSessionKey } = event;
  api.logger.info(
    `${TAG} [spawning] New subagent: ${childSessionKey} (from ${requesterSessionKey})`
  );

  return { status: "ok" };
}

/**
 * subagent_spawned: 心跳注册
 */
async function handleSubagentSpawned(
  event: PluginHookSubagentSpawnedEvent,
  api: OpenClawPluginApi
): Promise<void> {
  const { childSessionKey, runId } = event;

  activeSubagents.set(childSessionKey, {
    sessionKey: childSessionKey,
    runId: runId || "",
    startTime: Date.now(),
    lastHeartbeat: Date.now(),
    status: "running",
  });

  api.logger.info(
    `${TAG} [spawned] Registered: ${childSessionKey} (runId=${runId}, active=${activeSubagents.size})`
  );
}

/**
 * subagent_ended: 错误恢复
 */
async function handleSubagentEnded(
  event: PluginHookSubagentEndedEvent,
  api: OpenClawPluginApi
): Promise<void> {
  const { targetSessionKey, outcome, error } = event;

  const state = activeSubagents.get(targetSessionKey);
  if (state) {
    state.status = outcome === "ok" ? "completed" : "error";
    api.logger.info(
      `${TAG} [ended] ${targetSessionKey}: ${outcome}${error ? ` (${error})` : ""}`
    );
  }

  // Phase 2: 错误恢复逻辑
  if (config.errorRecoveryEnabled && outcome === "error") {
    api.logger.info(
      `${TAG} [recovery] Error recovery enabled, logging for analysis`
    );
    // 实际恢复逻辑需要更多信息，这里只做记录
  }
}

/**
 * before_prompt_build: Fork 缓存
 */
async function handleBeforePromptBuild(
  event: PluginHookBeforePromptBuildEvent,
  api: OpenClawPluginApi
): Promise<PluginHookBeforePromptBuildResult | void> {
  // 添加触发日志（info 级别，确保可见）
  api.logger.info(`${TAG} [before_prompt_build] Hook triggered (forkCache=${config.forkCacheEnabled})`);
  
  if (!config.forkCacheEnabled) return;

  // 计算 prefix hash
  const messages = event.messages || [];
  const prefixHash = computePrefixHash(messages);

  // 检查缓存
  const cached = forkCache.get(prefixHash);
  if (cached) {
    cached.reused = true;
    api.logger.info(
      `${TAG} [fork-cache] Cache hit for prefix ${prefixHash.slice(0, 8)}`
    );
  } else {
    forkCache.set(prefixHash, {
      prefixHash,
      timestamp: Date.now(),
      reused: false,
    });
    api.logger.info(`${TAG} [fork-cache] New prefix cached: ${prefixHash.slice(0, 8)}`);
  }

  // 清理旧缓存（保留最近 100 条）
  if (forkCache.size > 100) {
    const entries = Array.from(forkCache.entries());
    entries.sort((a, b) => b[1].timestamp - a[1].timestamp);
    forkCache = new Map(entries.slice(0, 100));
  }
}

// ============================================
// 资源清理
// ============================================
function cleanup(api: OpenClawPluginApi): void {
  api.logger.info(`${TAG} [cleanup] Starting cleanup`);

  // 1. 停止心跳监控
  stopHeartbeatMonitor(api);

  // 2. 清理活跃子 agent 记录
  const runningCount = Array.from(activeSubagents.values()).filter(
    (s) => s.status === "running"
  ).length;
  if (runningCount > 0) {
    api.logger.warn(
      `${TAG} [cleanup] ${runningCount} subagents still running at shutdown`
    );
  }
  activeSubagents.clear();

  // 3. 清理缓存
  forkCache.clear();

  api.logger.info(`${TAG} [cleanup] Completed`);
}

// ============================================
// 插件注册入口
// ============================================
export default function register(api: OpenClawPluginApi): void {
  // ==========================================
  // ==========================================

  // 解析配置
  config = parseConfig(api.pluginConfig);

  if (!config.enabled) {
    api.logger.info(`${TAG} Plugin disabled via config`);
    return;
  }

  api.logger.info(
    `${TAG} Registering plugin... ` +
      `maxConcurrent=${config.maxConcurrent}, ` +
      `heartbeat=${config.heartbeatIntervalSeconds}s, ` +
      `errorRecovery=${config.errorRecoveryEnabled}, ` +
      `forkCache=${config.forkCacheEnabled}`
  );

  // ==========================================
  // Phase 1: 注册 Hooks (使用 api.on 而非 api.hooks.register)
  // ==========================================

  // subagent_spawning: 并发控制
  api.on("subagent_spawning", async (event, _ctx) => {
    api.logger.info(`${TAG} [hook] subagent_spawning triggered`);
    return handleSubagentSpawning(event, api);
  });

  // subagent_spawned: 心跳注册
  api.on("subagent_spawned", async (event, _ctx) => {
    api.logger.info(`${TAG} [hook] subagent_spawned triggered`);
    await handleSubagentSpawned(event, api);
  });

  // subagent_ended: 错误恢复
  api.on("subagent_ended", async (event, _ctx) => {
    api.logger.info(`${TAG} [hook] subagent_ended triggered`);
    await handleSubagentEnded(event, api);
  });

  // before_prompt_build: Fork 缓存
  api.on("before_prompt_build", async (event, _ctx) => {
    return handleBeforePromptBuild(event, api);
  });

  // gateway_stop: 资源清理
  api.on("gateway_stop", async (_event, _ctx) => {
    cleanup(api);
  });

  // agent_end: 对话结束时清理
  api.on("agent_end", async (_event, _ctx) => {
    api.logger.info(`${TAG} [agent_end] Clearing active subagents`);
    const runningCount = Array.from(activeSubagents.values()).filter(
      (s) => s.status === "running"
    ).length;
    if (runningCount > 0) {
      api.logger.info(`${TAG} [agent_end] ${runningCount} subagents still running, marking as completed`);
    }
    activeSubagents.clear();
  });

  // session_end: 会话结束时清理
  api.on("session_end", async (_event, _ctx) => {
    api.logger.info(`${TAG} [session_end] Session ended, clearing state`);
    activeSubagents.clear();
  });

  // ==========================================
  // Phase 1: 启动心跳监控
  // ==========================================
  startHeartbeatMonitor(api);

  api.logger.info(`${TAG} Plugin registered successfully`);
}
