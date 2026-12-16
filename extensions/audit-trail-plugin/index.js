"use strict";
/**
 * audit-trail-plugin — append-only 审计账本（穷人版事件源）
 *
 * 目标：给系统一个"工具调用/记忆注入/压缩"的流水账，让根因可追溯从"快照依赖"
 *       升级为"流水账重算"。对应 dsh 的 "tool/call 先落账" 思想。
 *
 * 兼容性铁律：
 *  - 只读 hook 参数、只写自己的审计目录，不 import/不修改/不依赖任何现有插件
 *  - 所有 hook 都返回 undefined（不拦截），绝不影响主 Agent 流程
 *  - 写失败只记 console，绝不抛未捕获异常
 *  - 已有 config-audit.jsonl（配置写入审计）与本插件不同领域，互不干扰
 *
 * 触发场景 / 触发节点：
 *  | 事件             | 触发节点            | 记录内容                          |
 *  |------------------|--------------------|-----------------------------------|
 *  | tool/call        | before_tool_call   | 工具调用意图（执行前）            |
 *  | tool/result      | after_tool_call    | 结果/错误/耗时（执行后）          |
 *  | request/inject   | before_prompt_build| 请求构建（注入留痕基础版）        |
 *  | request/compact  | before/after_compaction | 压缩前后范围 + sessionFile 指针 |
 *  | daily/summary    | gateway_start      | 每日可读摘要                      |
 *
 * 存储：workspace/memory/audit/YYYY-MM-DD.jsonl（JSONL 追加）+ SUMMARY.md
 */

const path = require('path');
const auditStore = require('./lib/audit-store');


// ============================
// 工具函数
// ============================

function getLogger() {
  return {
    info: (msg) => console.log(`[audit-trail] ${msg}`),
    error: (msg) => console.error(`[audit-trail] ERROR: ${msg}`),
    debug: (msg) => console.log(`[audit-trail] DEBUG: ${msg}`)
  };
}

/** 敏感字段名：记录参数时对这些 key 的值打码 */
const SENSITIVE_KEY_RE = /(token|secret|key|password|passwd|apikey|api_key|auth|credential|private|bearer)/i;

/**
 * 安全摘要参数：嵌套对象压平为 key=value 摘要，超长截断，敏感值打码。
 * 目的：审计"调了什么"，而不是泄露完整敏感参数。
 */
function summarizeParams(params) {
  if (!params || typeof params !== 'object') return String(params || '').slice(0, 200);
  const parts = [];
  for (const [k, v] of Object.entries(params)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      parts.push(`${k}=[REDACTED]`);
      continue;
    }
    let valStr;
    if (v === null || v === undefined) valStr = String(v);
    else if (typeof v === 'object') {
      try { valStr = JSON.stringify(v); } catch { valStr = '[unserializable]'; }
    } else valStr = String(v);
    if (valStr.length > 120) valStr = valStr.slice(0, 120) + '…';
    parts.push(`${k}=${valStr}`);
  }
  return parts.join(' ').slice(0, 600);
}

/** 摘要工具结果：只留类型与长度，不落完整结果（结果可能巨大且含敏感信息） */
function summarizeResult(result) {
  if (result === null || result === undefined) return String(result);
  if (typeof result === 'string') return `<string len=${result.length}>`;
  if (typeof result === 'object') {
    try { return `<object keys=${Object.keys(result).length}>`; }
    catch { return '<object>'; }
  }
  return `<${typeof result}>`;
}

// ============================
// P1-2: 请求注入留痕 + 工具结果截断
// 触发场景：
//   - request/llm：每次真实发往模型的请求（llm_input），记录完整 systemPrompt 组成
//   - tool/truncated：记忆检索工具结果超限被截断（tool_result_persist，默认关）
// 触发节点：llm_input / tool_result_persist（官方 hook）
// 原则：留痕只记录"模型看到了什么"（不耦合注入源）；截断默认关闭、只针对记忆检索工具
// ============================

/** 提取 systemPrompt 中的 <tag>...</tag> 注入块（persona/profile/recent-conversation 等） */
const INJECT_BLOCK_SRC = '<([a-z][a-z0-9-]*)>([\\s\\S]*?)<\\/\\1>';
function analyzeInjectedBlocks(systemPrompt) {
  if (!systemPrompt) return [];
  const blocks = [];
  const re = new RegExp(INJECT_BLOCK_SRC, 'g');
  let m;
  while ((m = re.exec(systemPrompt)) !== null) {
    blocks.push({ tag: m[1], chars: m[2].length });
  }
  return blocks;
}

/** 截断超长工具结果文本，保留头部 + 截断标记 */
function truncateToolContent(text, limit) {
  if (!text || text.length <= limit) return text;
  return text.slice(0, limit) + `\n...[truncated by audit-trail P1-2: ${text.length - limit} chars]`;
}

// ============================
// 主注册函数
// ============================

function register(api) {
  const logger = getLogger();
  logger.info('register() called');


  if (!api || typeof api.on !== 'function') {
    logger.error('api.on not available');
    return;
  }

  try {
    // P1-2: 配置（截断默认关，避免行为突变）
    // [FIX 2026-08-17] 插件配置应读 api.pluginConfig (api.config 是全局配置, 此前导致 toolResultTruncate 从未生效)
    const pluginConfig = (api && (api.pluginConfig || api.config)) || {};
    const toolResultTruncate = pluginConfig.toolResultTruncate === true;
    const truncateLimit = typeof pluginConfig.truncateLimit === 'number' ? pluginConfig.truncateLimit : 8000;
    if (toolResultTruncate) logger.info(`P1-2 tool result truncate ENABLED (limit=${truncateLimit})`);

    // ---- tool/call：工具调用意图（执行前落账）----
    api.on('before_tool_call', async (event, ctx) => {
      try {
        await auditStore.append({
          type: 'tool/call',
          ts: Date.now(),
          sessionKey: (ctx && ctx.sessionKey) || undefined,
          runId: (event && event.runId) || undefined,
          toolCallId: (event && event.toolCallId) || undefined,
          toolName: (event && event.toolName) || undefined,
          paramsSummary: summarizeParams(event && event.params)
        });
      } catch (e) {
        logger.error(`append tool/call failed: ${e.message}`);
      }
      return undefined; // 不拦截
    });

    // ---- tool/result：工具执行结果 ----
    api.on('after_tool_call', async (event, ctx) => {
      try {
        await auditStore.append({
          type: 'tool/result',
          ts: Date.now(),
          sessionKey: (ctx && ctx.sessionKey) || undefined,
          runId: (event && event.runId) || undefined,
          toolCallId: (event && event.toolCallId) || undefined,
          toolName: (event && event.toolName) || undefined,
          ok: !(event && event.error),
          error: event && event.error ? String(event.error).slice(0, 500) : undefined,
          durationMs: (event && event.durationMs) || undefined,
          resultSummary: summarizeResult(event && event.result)
        });
      } catch (e) {
        logger.error(`append tool/result failed: ${e.message}`);
      }
    });

    // ---- request/inject：请求构建留痕（基础版）----
    api.on('before_prompt_build', async (event, ctx) => {
      try {
        await auditStore.append({
          type: 'request/inject',
          ts: Date.now(),
          sessionKey: (ctx && ctx.sessionKey) || undefined,
          runId: (event && event.runId) || undefined,
          trigger: (ctx && ctx.trigger) || undefined,
          channelId: (ctx && ctx.channelId) || undefined,
          promptLen: event && event.prompt ? event.prompt.length : 0,
          messagesCount: Array.isArray(event && event.messages) ? event.messages.length : 0
        });
      } catch (e) {
        logger.error(`append request/inject failed: ${e.message}`);
      }
    });

    // ---- request/compact before：压缩前快照 ----
    api.on('before_compaction', async (event, ctx) => {
      try {
        await auditStore.append({
          type: 'request/compact',
          phase: 'before',
          ts: Date.now(),
          sessionKey: (ctx && ctx.sessionKey) || undefined,
          runId: (event && event.runId) || undefined,
          messageCount: (event && event.messageCount) || 0,
          compactingCount: (event && event.compactingCount) || 0,
          tokenCount: (event && event.tokenCount) || 0,
          sessionFile: (event && event.sessionFile) || undefined
        });
      } catch (e) {
        logger.error(`append request/compact(before) failed: ${e.message}`);
      }
    });

    // ---- request/compact after：压缩后结果 ----
    api.on('after_compaction', async (event, ctx) => {
      try {
        await auditStore.append({
          type: 'request/compact',
          phase: 'after',
          ts: Date.now(),
          sessionKey: (ctx && ctx.sessionKey) || undefined,
          runId: (event && event.runId) || undefined,
          messageCount: (event && event.messageCount) || 0,
          compactedCount: (event && event.compactedCount) || 0,
          tokenCount: (event && event.tokenCount) || 0,
          sessionFile: (event && event.sessionFile) || undefined
        });
      } catch (e) {
        logger.error(`append request/compact(after) failed: ${e.message}`);
      }
    });

    // ---- P1-2: request/llm：完整输入留痕（model-visible means logged）----
    api.on('llm_input', async (event) => {
      try {
        const systemPrompt = (event && event.systemPrompt) || '';
        await auditStore.append({
          type: 'request/llm',
          ts: Date.now(),
          runId: (event && event.runId) || undefined,
          sessionId: (event && event.sessionId) || undefined,
          provider: (event && event.provider) || undefined,
          model: (event && event.model) || undefined,
          systemPromptLen: systemPrompt.length,
          promptLen: (event && event.prompt) ? event.prompt.length : 0,
          historyCount: Array.isArray(event && event.historyMessages) ? event.historyMessages.length : 0,
          injectedBlocks: analyzeInjectedBlocks(systemPrompt)
        });
      } catch (e) {
        logger.error(`append request/llm failed: ${e.message}`);
      }
    });

    // ---- P1-2: 工具结果截断（官方 tool_result_persist 落点，默认关）----
    api.on('tool_result_persist', (event) => {
      try {
        if (!toolResultTruncate) return undefined;
        const toolName = (event && event.toolName) || '';
        // 只处理记忆检索类工具的过大结果（行为收敛，避免误伤其他工具）
        if (toolName !== 'tdai_memory_search' && toolName !== 'tdai_conversation_search') return undefined;
        const message = event && event.message;
        if (!message || !Array.isArray(message.content)) return undefined;
        let changed = false;
        const newContent = message.content.map((block) => {
          if (block && block.type === 'text' && typeof block.text === 'string' && block.text.length > truncateLimit) {
            changed = true;
            return Object.assign({}, block, { text: truncateToolContent(block.text, truncateLimit) });
          }
          return block;
        });
        if (!changed) return undefined;
        const newMessage = Object.assign({}, message, { content: newContent });
        // 记录截断动作（fire-and-forget，不阻塞同步 hook）
        auditStore.append({
          type: 'tool/truncated',
          ts: Date.now(),
          toolName,
          toolCallId: (event && event.toolCallId) || undefined,
          limit: truncateLimit
        }).catch(() => {});
        return { message: newMessage };
      } catch (e) {
        logger.error(`tool_result_persist failed: ${e.message}`);
        return undefined;
      }
    });

    // ---- gateway_start：生成每日摘要 + 标记账本重启边界 ----
    api.on('gateway_start', async () => {
      try {
        await auditStore.append({ type: 'system/restart', ts: Date.now(), phase: 'gateway_start' });
        await auditStore.writeDailySummary();
        logger.info('gateway_start: restart marker written, daily summary generated');
      } catch (e) {
        logger.error(`gateway_start audit failed: ${e.message}`);
      }
    });

    logger.info('hooks registered (before_tool_call/after_tool_call/before_prompt_build/before_compaction/after_compaction/llm_input/tool_result_persist/gateway_start)');
  } catch (e) {
    logger.error(`register failed: ${e.message}`);
  }
}

module.exports = { default: register, register, summarizeParams, summarizeResult, analyzeInjectedBlocks, truncateToolContent };
