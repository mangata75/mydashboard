"use strict";
/**
 * Preemptive Context Engine v1.1.0
 *
 * 真异步预压缩引擎（Step 2）——基于 assemble 采集真实信号 + maintain 回合后异步预压
 *
 * 背景（2026-08-31 深挖结论）：
 *   v1.0.0 事故：用「会话文件字节/3」估算 token，3.9MB JSONL 被当成 131 万 token
 *   （实际 Pi 算法仅 44 万），且 Pi 有 DM 历史限制（limitHistoryTurns）每次只发最近消息，
 *   真实 LLM 上下文（usage.total≈80k）远小于文件。故文件大小估算彻底废弃。
 *
 * 正确信号（源码实锤）：
 *   - assemble() 在请求前收到 Pi「裁剪+sanitize 后即将发送的 messages」+ tokenBudget
 *     （= resolveContextWindowInfo → agents.defaults.contextTokens = 780000）
 *   - Pi 的 estimateTokens（@mariozechner/pi-coding-agent）算法 = 纯字符数/4
 *     （image 按 4800 字符），已在本插件完整复刻，估算与 Pi 一致
 *   - 完整 prompt ≈ assemble.messages token + 固定开销（系统提示+工具定义，fixedOverheadTokens）
 *
 * 异步预压闭环（时序）：
 *   请求 T：assemble(T) 估算 messages token → 存入内存缓存
 *   回合 T 结束：maintain(T) 读缓存 → 若完整 prompt ≥ 预压线 → delegate 原生压缩（不 force）
 *   请求 T+1：上下文已压好 → 无同步卡顿
 *
 * 触发场景 / 触发节点：
 *   - assemble()：每次请求前（Pi assembleAttemptContextEngine）→ 只读+采集信号，透传返回
 *   - maintain()：每次回合后（Pi finalizeAttemptContextEngineTurn，reason="turn"）→ 预压执行
 *   - compact()：Pi 主动/overflow 路径 → 原样委托 delegateCompactionToRuntime
 *
 * 安全设计：
 *   - fail-open：assemble/maintain/compact 任何异常 → 放行
 *   - 不 force：由原生 already_compacted_recently 保护把关
 *   - ownsCompaction=false：Pi 原生 auto-compaction 保留（精确决策+兜底），
 *     本引擎异步预压只做「提前量」；already_compacted_recently 防双压
 *   - 平时零触发：DM 历史限制下 assemble.messages token 远低于预压线（保险定位）
 */
const fs = require("fs");

let sdk = null;
try {
  sdk = require("openclaw/plugin-sdk");
} catch (err) {
  try {
    sdk = require("openclaw/plugin-sdk/core");
  } catch (err2) {
    sdk = null;
  }
}

const DEFAULT_CONFIG = {
  contextWindow: 780000, // 对齐 agents.defaults.contextTokens（assemble tokenBudget）
  reserveTokensFloor: 80000, // 对齐 compaction.reserveTokensFloor
  asyncThresholdRatio: 0.85, // 预压线 = contextWindow × 此值
  fixedOverheadTokens: 38000, // 系统提示+工具定义固定开销（2026-08-31 实测校准：usage完整prompt 97802 - assemble消息 59930 ≈ 37872）
  diagEvery: 20, // assemble 诊断日志节流（每 N 次打一条）
};

function log(...args) {
  console.log("[preemptive-engine]", ...args);
}

// ===== 复刻 Pi (@mariozechner/pi-coding-agent) estimateTokens 精确算法 =====
function estimateTokensMessage(msg) {
  if (!msg || typeof msg !== "object") return 0;
  const c = msg.content;
  const role = msg.role;
  let chars = 0;
  if (role === "user") {
    if (typeof c === "string") chars = c.length;
    else if (Array.isArray(c)) for (const b of c) if (b && b.type === "text" && b.text) chars += b.text.length;
    return Math.ceil(chars / 4);
  }
  if (role === "assistant") {
    for (const b of c || []) {
      if (!b) continue;
      if (b.type === "text") chars += b.text.length;
      else if (b.type === "thinking") chars += b.thinking.length;
      else if (b.type === "toolCall") chars += b.name.length + JSON.stringify(b.arguments || {}).length;
    }
    return Math.ceil(chars / 4);
  }
  if (role === "custom" || role === "toolResult") {
    if (typeof c === "string") chars = c.length;
    else for (const b of c || []) {
      if (!b) continue;
      if (b.type === "text" && b.text) chars += b.text.length;
      if (b.type === "image") chars += 4800; // Pi: image ≈ 1200 tokens
    }
    return Math.ceil(chars / 4);
  }
  if (role === "bashExecution") {
    chars = (msg.command || "").length + (msg.output || "").length;
    return Math.ceil(chars / 4);
  }
  if (role === "branchSummary" || role === "compactionSummary") {
    chars = (msg.summary || "").length;
    return Math.ceil(chars / 4);
  }
  return 0;
}

function createEngine(cfg) {
  const trigger = cfg.contextWindow - cfg.reserveTokensFloor; // 700000
  const asyncThreshold = Math.floor(cfg.contextWindow * cfg.asyncThresholdRatio); // 663000
  const state = new Map(); // sessionKey -> { messagesTokens, atMs }
  let diagCount = 0;

  return {
    info: {
      id: "preemptive",
      name: "Preemptive Context Engine",
      version: "1.1.0",
      ownsCompaction: false, // 保留 Pi 原生 auto-compaction 精确决策 + 本引擎异步预压提前量
    },

    async bootstrap() {
      return { bootstrapped: true };
    },

    // 请求前：采集 Pi 即将发送的消息 token（最准信号），透传不干预
    async assemble(params) {
      try {
        const messages = Array.isArray(params.messages) ? params.messages : [];
        const messagesTokens = messages.reduce((s, m) => s + estimateTokensMessage(m), 0);
        if (params.sessionKey) {
          state.set(params.sessionKey, { messagesTokens, atMs: Date.now() });
        }
        diagCount++;
        if (diagCount === 1 || diagCount % cfg.diagEvery === 0) {
          const promptTokens = messagesTokens + cfg.fixedOverheadTokens;
          log(
            `assemble(${params.sessionKey ?? params.sessionId}) messages=${messages.length} msgsTokens=${messagesTokens} +overhead=${cfg.fixedOverheadTokens} ≈ prompt=${promptTokens} / budget=${params.tokenBudget ?? "?"} → ${
              promptTokens >= asyncThreshold ? "NEAR WALL (maintain will precompact)" : "safe"
            }`
          );
        }
        return { messages: params.messages, estimatedTokens: messagesTokens };
      } catch (err) {
        log(`assemble failed (pass-through): ${String(err)}`);
        return { messages: params.messages, estimatedTokens: 0 };
      }
    },

    // 回合后：读 assemble 信号，达预压线 → 异步委托原生压缩（不 force）
    async maintain({ sessionId, sessionKey, sessionFile, runtimeContext }) {
      try {
        const sig = state.get(sessionKey);
        if (!sig) {
          // 无 assemble 信号（如直接 maintain 场景）→ 放行，绝不猜测
          return { changed: false, bytesFreed: 0, rewrittenEntries: 0 };
        }
        const promptTokens = sig.messagesTokens + cfg.fixedOverheadTokens;
        if (promptTokens < asyncThreshold) {
          return { changed: false, bytesFreed: 0, rewrittenEntries: 0 };
        }
        if (!sdk) {
          log("sdk unavailable, fail-open");
          return { changed: false, bytesFreed: 0, rewrittenEntries: 0 };
        }
        log(
          `maintain(${sessionKey}) promptTokens≈${promptTokens} (msgs=${sig.messagesTokens}+overhead=${cfg.fixedOverheadTokens}) ≥ ${asyncThreshold} → delegate preemptive compaction (no force)`
        );
        const res = await sdk.delegateCompactionToRuntime({
          sessionId,
          sessionKey,
          sessionFile,
          tokenBudget: trigger,
          currentTokenCount: sig.messagesTokens,
          force: false,
          runtimeContext,
        });
        log(`maintain delegate → ok=${res.ok} compacted=${res.compacted} reason=${res.reason}`);
        return {
          changed: res.compacted === true,
          bytesFreed: 0,
          rewrittenEntries: 0,
          reason: res.reason,
        };
      } catch (err) {
        log(`maintain failed (fail-open): ${String(err)}`);
        return { changed: false, bytesFreed: 0, rewrittenEntries: 0 };
      }
    },

    // SessionManager 处理消息持久化，本引擎不重复入库
    async ingest() {
      return { ingested: false };
    },

    // 复用原生压缩（Pi 主动压缩 / overflow 恢复路径调用）
    async compact(params) {
      if (!sdk) {
        log("compact: sdk unavailable, fail-open");
        return { ok: false, compacted: false, reason: "sdk unavailable" };
      }
      return await sdk.delegateCompactionToRuntime(params);
    },

    async dispose() {},
  };
}


exports.default = function register(api) {
  try {
    if (!api || typeof api.registerContextEngine !== "function") {
      log("api.registerContextEngine not available, abort");
      return;
    }
    const cfg = { ...DEFAULT_CONFIG, ...(api.config?.preemptiveEngine || {}) };
    const result = api.registerContextEngine("preemptive", () => createEngine(cfg));
    if (result && result.ok === false) {
      log(`registration failed: existing owner ${result.existingOwner}`);
      return;
    }
    log(
      `registered (id=preemptive, v1.1.0, contextWindow=${cfg.contextWindow}, asyncThreshold=${Math.floor(
        cfg.contextWindow * cfg.asyncThresholdRatio
      )}, fixedOverhead=${cfg.fixedOverheadTokens}, ownsCompaction=false)`
    );
  } catch (err) {
    log(`register error: ${String(err)}`);
  }
};
