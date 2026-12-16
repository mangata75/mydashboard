/**
 * Context Optimizer Plugin v4.0
 * 
 * 异步模型精简插件
 * - 准确读取 usage.input 获取真实 token 数
 * - 60k tokens 时启动异步 LLM 精简任务
 * - session_before_compact hook 触发时使用缓存结果（零延迟）
 * - 使用 LLM 智能总结，保留关键决策、参数配置、重要结论
 */

import * as fs from 'fs';
import * as path from 'path';

// ============================
// 配置
// ============================

const DEFAULT_CONFIG = {
  triggerThreshold: 140000,      // 触发精简的阈值
  preemptiveThreshold: 120000,   // 预精简阈值（提前触发，给 LLM 调用留时间）
  targetTokens: 40000,           // 目标 token 数
  preserveRecentTurns: 3,        // 强制保留最近N轮对话（防止丢失最新上下文）
  llmEndpoint: '',               // LLM API 端点
  llmModel: 'glm-5',             // LLM 模型
  llmApiKey: '',                 // LLM API Key
  cacheTimeout: 300000           // 缓存有效期（5分钟）
};

// ============================
// 内部会话白名单 (全局放行)
// ============================

/**
 * 判断是否为内部/系统会话, 这类会话跳过上下文优化。
 * 参考 memory-tdai 的 SessionFilter。
 */
function isInternalSession(sessionId: string | null): boolean {
  if (!sessionId) return false;
  if (sessionId.startsWith('memory-')) return true;
  if (sessionId.includes(':memory-scene-extract-')) return true;
  if (sessionId.includes(':subagent:')) return true;
  if (sessionId.startsWith('temp:')) return true;
  if (sessionId.includes(':cron:')) return true;
  if (sessionId.includes('memory-l1-extraction-')) return true;
  return false;
}


let config = DEFAULT_CONFIG;

// ============================
// Transcript 读取
// ============================

interface SessionUsage {
  input: number;
  output: number;
  totalTokens: number;
}

interface TranscriptEntry {
  id?: string;
  type?: string;
  message?: any;
  usage?: SessionUsage;
  timestamp?: number;
}

/**
 * 从 transcript 最后一条记录读取 usage 字段
 * 这是最准确的 token 计数方式
 */
async function readSessionUsage(sessionId: string): Promise<SessionUsage | null> {
  const storePath = process.env.OPENCLAW_STORE_PATH || '/root/.openclaw';
  const transcriptPath = path.join(storePath, 'agents', 'main', 'sessions', `${sessionId}.jsonl`);
  
  try {
    const content = await fs.promises.readFile(transcriptPath, 'utf-8');
    const lines = content.trim().split('\n');
    
    // 从最后一行往前找 usage 字段
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const json: TranscriptEntry = JSON.parse(lines[i]);
        if (json.usage && typeof json.usage.input === 'number') {
          return json.usage;
        }
      } catch {}
    }
    
    return null;
  } catch (err: any) {
    if (err?.code === 'ENOENT') return null; // internal session temp file
    console.log(`[context-optimizer] readSessionUsage error:`, err);
    return null;
  }
}

/**
 * 读取完整 transcript 内容
 */
async function readSessionTranscript(sessionId: string): Promise<string> {
  const storePath = process.env.OPENCLAW_STORE_PATH || '/root/.openclaw';
  const transcriptPath = path.join(storePath, 'agents', 'main', 'sessions', `${sessionId}.jsonl`);
  
  try {
    return await fs.promises.readFile(transcriptPath, 'utf-8');
  } catch {
    return '';
  }
}

/**
 * 解析 transcript 中的消息
 */
function parseTranscriptMessages(content: string): any[] {
  if (!content) return [];
  
  const lines = content.trim().split('\n');
  const messages: any[] = [];
  
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const json: TranscriptEntry = JSON.parse(line);
      if (json.message) {
        messages.push(json.message);
      }
    } catch {}
  }
  
  return messages;
}

// ============================
// Token 估算（备用，当 usage 字段不存在时）
// ============================

/**
 * 从消息内容中提取文本
 * content 可能是：
 * - 字符串
 * - 数组 [{type: 'text', text: '...'}, {type: 'toolCall', ...}, {type: 'toolResult', ...}]
 */
function extractTextFromContent(content: any): string {
  if (!content) return '';
  
  if (typeof content === 'string') {
    return content;
  }
  
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      if (!block) continue;
      
      if (block.type === 'text' && typeof block.text === 'string') {
        parts.push(block.text);
      } else if (block.type === 'toolCall') {
        parts.push(block.name || '');
        if (block.arguments) {
          try {
            parts.push(typeof block.arguments === 'string' 
              ? block.arguments 
              : JSON.stringify(block.arguments));
          } catch {}
        }
      } else if (block.type === 'toolResult') {
        if (typeof block.content === 'string') {
          parts.push(block.content);
        } else if (Array.isArray(block.content)) {
          parts.push(extractTextFromContent(block.content));
        }
      }
    }
    return parts.join(' ');
  }
  
  // 其他情况，尝试 JSON 序列化
  try {
    return JSON.stringify(content);
  } catch {
    return '';
  }
}

/**
 * 分割消息：最近N轮 vs 历史
 * "一轮" = 用户消息 + 助手回复（成对）
 */
function splitRecentMessages(messages: any[], preserveTurns: number): {
  recent: any[];
  history: any[];
} {
  if (preserveTurns <= 0 || messages.length === 0) {
    return { recent: [], history: messages };
  }
  
  // 从后往前找，识别"轮"
  // 一轮 = 用户消息 + 后续的助手/工具消息（直到下一个用户消息）
  const recent: any[] = [];
  let turnCount = 0;
  let i = messages.length - 1;
  
  while (i >= 0 && turnCount < preserveTurns) {
    const msg = messages[i];
    
    // 用户消息标志着一轮的开始
    if (msg.role === 'user') {
      turnCount++;
    }
    
    recent.unshift(msg);
    i--;
  }
  
  // 剩余的是历史
  const history = messages.slice(0, i + 1);
  
  console.log(`[context-optimizer] Split: ${history.length} history + ${recent.length} recent (${turnCount} turns preserved)`);
  
  return { recent, history };
}

/**
 * 估算消息的 token 数
 * 注意：这是备用方案，优先使用 usage 字段
 */
function quickEstimate(messages: any[]): number {
  let totalChars = 0;
  
  for (const msg of messages || []) {
    // 处理 content 字段
    totalChars += extractTextFromContent(msg.content).length;
    
    // 处理 tool_calls 字段（OpenAI 格式）
    if (msg.tool_calls && Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls) {
        if (tc.function) {
          totalChars += (tc.function.name || '').length;
          totalChars += (tc.function.arguments || '').length;
        }
      }
    }
    
    // 处理 role 等元数据
    totalChars += (msg.role || '').length;
    totalChars += (msg.name || '').length;
  }
  
  // 中文约 1.5 字符/token，英文约 4 字符/token，取中间值 3
  return Math.ceil(totalChars / 3);
}

// ============================
// LLM 精简
// ============================

const SUMMARIZE_PROMPT = `你是上下文精简专家。请分析以下对话历史，生成一个结构化摘要。

## 输出要求（严格格式）
### 核心决策
- [决策内容及其背景]

### 关键参数
- [参数名]: [值]

### 未完成任务
- [任务描述]

### 重要结论
- [结论内容]

### 上下文约束
- [约束条件]

## 输入对话
`;

interface LLMConfig {
  endpoint: string;
  model: string;
  apiKey: string;
}

function getLLMConfig(): LLMConfig {
  // 优先从插件配置读取
  if (config.llmEndpoint && config.llmApiKey) {
    return {
      endpoint: config.llmEndpoint,
      model: config.llmModel || 'glm-5',
      apiKey: config.llmApiKey
    };
  }
  
  // 其次从环境变量读取
  const endpoint = process.env.LLM_ENDPOINT || process.env.OPENAI_BASE_URL;
  const model = process.env.LLM_MODEL || process.env.OPENAI_MODEL || 'glm-5';
  const apiKey = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY;
  
  if (endpoint && apiKey) {
    return { endpoint, model, apiKey };
  }
  
  // 默认：从 openclaw 配置读取 Ark（火山引擎）API
  try {
    const configPath = path.join(process.env.HOME || '/root', '.openclaw/openclaw.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    const fullConfig = JSON.parse(raw);
    const arkConfig = fullConfig.models?.providers?.arkcode || {};
    const arkEndpoint = arkConfig.baseUrl || 'https://ark.cn-beijing.volces.com/api/coding/v3';
    const arkKey = arkConfig.apiKey || '';
    // [2026-08-17] 模型跟随主模型(实时): 除非 env CONTEXT_OPTIMIZER_MODEL 显式覆盖,
    // 否则每次精简实时读 agents.defaults.model —— 主模型切换后自动跟随, 无需重启。
    let rawModel = config.llmModel || 'glm-5';
    if (!process.env.CONTEXT_OPTIMIZER_MODEL) {
      const dm = fullConfig.agents?.defaults?.model;
      if (dm) {
        rawModel = typeof dm === 'string' ? dm : (dm.primary || rawModel);
      }
    }
    const arkModel = rawModel.includes('/') ? rawModel.split('/').pop()! : rawModel;
    return {
      endpoint: arkEndpoint,
      model: arkModel,
      apiKey: arkKey
    };
  } catch {
    return {
      endpoint: 'https://ark.cn-beijing.volces.com/api/coding/v3',
      model: 'deepseek-v4-flash',
      apiKey: ''
    };
  }
}

async function callLLM(messages: any[], config: LLMConfig, preserveTurns: number = 3): Promise<string> {
  const endpoint = config.endpoint.replace(/\/$/, '');
  const url = `${endpoint}/chat/completions`;
  
  // 分割：只精简历史，保留最近N轮
  const { recent, history } = splitRecentMessages(messages, preserveTurns);
  
  if (history.length === 0) {
    console.log(`[context-optimizer] No history to summarize, all ${messages.length} messages are recent`);
    return '[当前对话较短，无需精简]';
  }
  
  // 只对历史部分构建精简输入
  const conversationText = history.map((msg) => {
    const role = msg.role === 'user' ? '👤' : msg.role === 'assistant' ? '🤖' : '🔧';
    const content = extractTextFromContent(msg.content);
    return `${role} ${content.substring(0, 800)}`;  // 增加每条消息的截取长度
  }).join('\n\n');
  
  console.log(`[context-optimizer] LLM input: ${conversationText.length} chars from ${history.length} history messages (${recent.length} recent preserved)`);
  
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: 'system', content: SUMMARIZE_PROMPT },
        { role: 'user', content: conversationText }
      ],
      temperature: 0.3,
      max_tokens: 2000
    })
  });
  
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM API error: ${response.status} - ${errorText}`);
  }
  
  const data = await response.json();
  return data.choices[0]?.message?.content || '';
}

async function llmSummarize(messages: any[], preserveTurns: number = 3): Promise<string> {
  const llmConfig = getLLMConfig();
  
  if (!llmConfig.apiKey) {
    console.log('[context-optimizer] WARNING: No LLM API key configured, falling back to rule-based summary');
    return fallbackSummary(messages);
  }
  
  try {
    console.log(`[context-optimizer] Calling LLM ${llmConfig.model} for summarization (preserving ${preserveTurns} recent turns)...`);
    const summary = await callLLM(messages, llmConfig, preserveTurns);
    console.log(`[context-optimizer] LLM summary complete: ${summary.length} chars`);
    return summary;
  } catch (err) {
    console.log(`[context-optimizer] LLM call failed:`, err);
    return fallbackSummary(messages);
  }
}

// 备用：规则-based 摘要（LLM 失败时）
function fallbackSummary(messages: any[]): string {
  const keyPoints: string[] = [];
  
  const DECISION_PATTERNS = [
    /决定|确定|确认|选择|采用|方案/,
    /最终|最后|结论|结果/,
    /参数|配置|阈值|设置/,
    /修复|问题|错误|bug/i,
    /需求|要求|功能/
  ];
  
  for (const msg of messages) {
    // 使用 extractTextFromContent 处理数组
    const content = extractTextFromContent(msg.content);
    
    if (msg.role === 'user' && content.length > 10) {
      for (const pattern of DECISION_PATTERNS) {
        if (pattern.test(content)) {
          keyPoints.push(`[用户] ${content.substring(0, 150)}`);
          break;
        }
      }
    } else if (msg.role === 'assistant' && content.length > 20) {
      // 提取助手的结论性内容
      if (/结论|完成|成功|失败|错误/.test(content)) {
        keyPoints.push(`[AI] ${content.substring(0, 150)}`);
      }
    }
  }
  
  // 去重
  const uniquePoints = [...new Set(keyPoints)].slice(0, 10);
  
  return uniquePoints.length > 0 
    ? `### 核心决策\n${uniquePoints.map(k => `- ${k}`).join('\n')}`
    : '[历史已精简，无关键决策]';
}

// ============================
// 缓存管理
// ============================

interface CacheEntry {
  sessionId: string;
  summary: string;
  tokensBefore: number;
  messageCount: number;
  timestamp: number;
}

const optimizationCache = new Map<string, CacheEntry>();

// ============================
// P1-1 压缩可回溯：source 指针（根因可追溯）
// 触发场景：session_before_compact 压缩发生时
// 触发节点：sessionBeforeCompactHandler 的返回点（缓存命中 + 同步精简）
// 原则：只加溯源头部，不改动任何精简逻辑；不写审计账本（由 audit-trail-plugin 记录，避免重复）
// ============================
function buildSourceHeader(sessionId: string | null, sessionFile: string | undefined, historyCount: number, recentCount: number, tokensBefore?: number): string {
  const file = sessionFile || (sessionId
    ? path.join(process.env.OPENCLAW_STORE_PATH || '/root/.openclaw', 'agents', 'main', 'sessions', `${sessionId}.jsonl`)
    : 'unknown');
  return [
    '【压缩溯源】',
    `来源文件: ${file}`,
    `历史压缩: ${historyCount} 条`,
    `保留最近: ${recentCount} 轮`,
    `原token: ${tokensBefore ?? 'unknown'}`,
    `压缩时间: ${new Date().toISOString()}`,
    '原文保留: 压缩后原文仍存于上述会话文件，可据此回溯。',
    '---',
    ''
  ].join('\n');
}

/**
 * [P1-1 预精简替换] 构建替换消息：摘要消息（带 source 指针） + 保留最近 N 轮完整消息
 * 触发场景：before_prompt_build 命中预精简缓存 且 tokens >= triggerThreshold(140k)
 * 触发节点：beforePromptBuildHandler 缓存命中分支
 * 原则：替换而非删除——原文保留在 sessionFile（仅改内存 event.messages 不落盘），
 *       替换后消息带 buildSourceHeader 溯源指针，支持 P1-1 压缩可回溯。
 */
function buildReplacementMessages(messages: any[], summary: string, preserveTurns: number, sessionId: string, sessionFile?: string, tokensBefore?: number): any[] {
  const { recent } = splitRecentMessages(messages || [], preserveTurns);
  const sourceHeader = buildSourceHeader(sessionId, sessionFile, (messages || []).length, recent.length, tokensBefore);
  const summaryMsg = {
    role: 'assistant',
    content: sourceHeader + summary
  };
  return [summaryMsg, ...recent];
}

// ============================
// Hooks
// ============================


/**
 * 从 context 中提取正确的 sessionId
 */
function extractSessionId(ctx: any): string | null {
  // 尝试多种可能的路径
  return ctx?.sessionId 
    || ctx?.session?.id 
    || ctx?.sessionKey 
    || null;
}

/**
 * before_prompt_build: 监控并启动异步精简
 */
async function beforePromptBuildHandler(event: any, ctx: any) {
  const sessionId = extractSessionId(ctx);
  
  if (!sessionId) {
    // 尝试从 event 中获取
    const eventSessionId = event?.sessionId || event?.session?.id;
    if (!eventSessionId) {
      console.log('[context-optimizer] before_prompt_build: no sessionId available');
      return;
    }
  }
  
  const actualSessionId = sessionId || event?.sessionId || event?.session?.id;
  
  // 内部会话全局放行 — 跳过上下文优化
  if (isInternalSession(actualSessionId)) {
    return;
  }
  
  // 读取真实 token 数（从 usage 字段）
  const usage = await readSessionUsage(actualSessionId);
  let currentTokens: number;
  
  if (usage) {
    currentTokens = usage.input;
    console.log(`[context-optimizer] before_prompt_build: ${currentTokens} tokens (from usage.input)`);
  } else {
    // 备用：估算
    const transcript = await readSessionTranscript(actualSessionId);
    const messages = parseTranscriptMessages(transcript);
    currentTokens = quickEstimate(messages);
    console.log(`[context-optimizer] before_prompt_build: ~${currentTokens} tokens (estimated)`);
  }
  
  // 如果超过预精简阈值且没有缓存，启动异步 LLM 精简
  if (currentTokens >= config.preemptiveThreshold && !optimizationCache.has(actualSessionId)) {
    console.log(`[context-optimizer] 🚀 Starting async LLM summarization at ${currentTokens} tokens (threshold: ${config.preemptiveThreshold})`);
    
    // 读取消息用于精简
    const transcript = await readSessionTranscript(actualSessionId);
    const messages = parseTranscriptMessages(transcript);
    
    // 异步执行 LLM 精简，不阻塞当前请求
    llmSummarize(messages, config.preserveRecentTurns).then(summary => {
      optimizationCache.set(actualSessionId, {
        sessionId: actualSessionId,
        summary,
        tokensBefore: currentTokens,
        messageCount: messages.length,
        timestamp: Date.now()
      });
      
      console.log(`[context-optimizer] ✅ Async LLM summarization cached (${summary.length} chars, ${messages.length} messages)`);
    }).catch(err => {
      console.log(`[context-optimizer] ❌ Async summarization failed:`, err.message);
    });
  }
  
  // 检查缓存状态
  const cached = optimizationCache.get(actualSessionId);
  if (cached) {
    const age = Math.round((Date.now() - cached.timestamp) / 1000);
    console.log(`[context-optimizer] Cache exists: ${cached.summary.length} chars, ${age}s old`);
    
    // [P1-1 预精简替换] 超触发阈值且缓存有效 → 真正替换 event.messages（摘要 + 保留最近N轮）
    // event.messages 是 activeSession.messages 的同一引用，就地 splice 后本次请求即用替换后消息
    if (currentTokens >= config.triggerThreshold && Date.now() - cached.timestamp < config.cacheTimeout) {
      const beforeCount = (event.messages || []).length;
      const replacement = buildReplacementMessages(
        event.messages || [],
        cached.summary,
        config.preserveRecentTurns,
        actualSessionId,
        event?.sessionFile,
        cached.tokensBefore
      );
      if (beforeCount > 0 && replacement.length < beforeCount) {
        event.messages.splice(0, event.messages.length, ...replacement);
        console.log(`[context-optimizer] 🔁 已替换 event.messages: ${beforeCount} → ${replacement.length} (摘要[${replacement[0]?.content?.length || 0} chars] + 保留最近${config.preserveRecentTurns}轮) tokens: ${currentTokens} ≥ ${config.triggerThreshold}`);
        optimizationCache.delete(actualSessionId);
      } else {
        console.log(`[context-optimizer] ⚠️ 跳过替换: before=${beforeCount} after=${replacement.length}`);
      }
    }
  }
}

/**
 * session_before_compact: 使用缓存结果或同步精简
 */
async function sessionBeforeCompactHandler(event: any, ctx: any) {
  const sessionId = extractSessionId(ctx) || event?.sessionId;
  
  console.log(`[context-optimizer] session_before_compact triggered for session: ${sessionId}`);
  
  // 内部会话全局放行 — 跳过精简
  if (isInternalSession(sessionId)) {
    console.log(`[context-optimizer] Skipping internal session: ${sessionId}`);
    return null;
  }
  
  if (!sessionId) {
    console.log('[context-optimizer] No sessionId, skipping');
    return null;
  }
  
  // 检查缓存
  const cached = optimizationCache.get(sessionId);
  
  if (cached && Date.now() - cached.timestamp < config.cacheTimeout) {
    console.log(`[context-optimizer] ✅ Using cached LLM summary (零延迟, ${cached.summary.length} chars)`);
    optimizationCache.delete(sessionId);
    
    const cachedSourceHeader = buildSourceHeader(sessionId, event?.sessionFile, cached.messageCount, config.preserveRecentTurns, cached.tokensBefore);
    return {
      compaction: {
        summary: cachedSourceHeader + cached.summary,
        firstKeptEntryId: event?.preparation?.firstKeptEntryId,
        tokensBefore: cached.tokensBefore
      }
    };
  }
  
  // 没有有效缓存，同步执行 LLM 精简
  console.log(`[context-optimizer] ⚠️ No valid cache, running sync LLM summarization`);
  
  // 从 event 获取消息
  let messages = event?.preparation?.messagesToSummarize;
  
  // 如果没有，从 transcript 读取
  if (!messages || messages.length === 0) {
    const transcript = await readSessionTranscript(sessionId);
    messages = parseTranscriptMessages(transcript);
  }
  
  console.log(`[context-optimizer] Summarizing ${messages?.length || 0} messages (preserving ${config.preserveRecentTurns} recent turns)...`);
  
  const summary = await llmSummarize(messages || [], config.preserveRecentTurns);
  
  console.log(`[context-optimizer] ✅ Sync LLM summarization complete (${summary.length} chars)`);
  
  const syncSourceHeader = buildSourceHeader(sessionId, event?.sessionFile, (messages || []).length, config.preserveRecentTurns, event?.preparation?.tokensBefore);
  return {
    compaction: {
      summary: syncSourceHeader + summary,
      firstKeptEntryId: event?.preparation?.firstKeptEntryId,
      tokensBefore: event?.preparation?.tokensBefore
    }
  };
}

// ============================
// 插件注册
// ============================

export default function register(api: any) {
  console.log('[context-optimizer] register() called');
  
  if (!api || typeof api.on !== 'function') {
    console.log('[context-optimizer] ERROR: api.on not available');
    return;
  }
  
  
  // 合并配置
  // [FIX 2026-08-17] api.config 是 OpenClaw 全局配置; 插件配置应读 api.pluginConfig
  // (memory-tdai 一直用 api.pluginConfig 才正确生效; 本插件此前用错字段导致配置从未生效)
  const pluginCfg = (api as any).pluginConfig || api.config;
  if (pluginCfg) {
    config = { ...DEFAULT_CONFIG, ...pluginCfg };
  }
  
  // Fallback: 如果 llmModel 未显式配置，从 openclaw.json 读取 agents.defaults.model
  // 兼容旧版字符串格式和新版 { primary: "provider/model" } 对象格式
  if (!config.llmModel || config.llmModel === DEFAULT_CONFIG.llmModel) {
    try {
      const configPath = path.join(process.env.HOME || '/root', '.openclaw/openclaw.json');
      const raw = fs.readFileSync(configPath, 'utf-8');
      const fullConfig = JSON.parse(raw);
      const defaultModel = fullConfig.agents?.defaults?.model;
      if (defaultModel) {
        if (typeof defaultModel === 'string') {
          config.llmModel = defaultModel;
        } else if (typeof defaultModel === 'object' && defaultModel.primary && typeof defaultModel.primary === 'string') {
          config.llmModel = defaultModel.primary;
        }
        if (config.llmModel && config.llmModel !== DEFAULT_CONFIG.llmModel) {
          console.log(`[context-optimizer] llmModel: fallback to agents.defaults.model (${config.llmModel})`);
        }
      }
    } catch (err) {
      console.log('[context-optimizer] Failed to read agents.defaults.model, using configured value');
    }
  }
  
  // 允许通过环境变量覆盖
  // ⚠️ [B1-1] 命名错位(2026-08-17 审计确认): 变量名 CONTEXT_OPTIMIZER_THRESHOLD 实际覆盖的是
  //   preemptiveThreshold(预精简阈值), 不是 triggerThreshold(触发精简阈值)。
  //   配置单一事实源见: workspace/scripts/dump-effective-config.js
  //   后续若改名, 需同步 dump-effective-config.js 的 envOverrides 映射。
  if (process.env.CONTEXT_OPTIMIZER_THRESHOLD) {
    config.preemptiveThreshold = parseInt(process.env.CONTEXT_OPTIMIZER_THRESHOLD, 10);
  }
  if (process.env.CONTEXT_OPTIMIZER_MODEL) {
    config.llmModel = process.env.CONTEXT_OPTIMIZER_MODEL;
  }
  
  console.log('[context-optimizer] Config:', {
    preemptiveThreshold: config.preemptiveThreshold,
    triggerThreshold: config.triggerThreshold,
    targetTokens: config.targetTokens,
    preserveRecentTurns: config.preserveRecentTurns,
    llmModel: config.llmModel
  });
  
  try {
    // 注册 before_prompt_build hook（监控用）
    api.on('before_prompt_build', beforePromptBuildHandler);
    console.log('[context-optimizer] ✅ before_prompt_build hook registered');
    
    // 注册 session_before_compact hook（精简用）
    api.on('session_before_compact', sessionBeforeCompactHandler);
    console.log('[context-optimizer] ✅ session_before_compact hook registered');
    
    console.log('[context-optimizer] ✅ All hooks registered successfully (v4.0)');
  } catch (err) {
    console.log('[context-optimizer] ❌ ERROR registering hooks:', err);
  }
}

export const openclaw = {
  id: 'context-optimizer',
  name: 'Context Optimizer',
  version: '4.0.0'
};
