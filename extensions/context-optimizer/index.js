"use strict";
/**
 * Context Optimizer Plugin v4.0
 *
 * 异步模型精简插件
 * - 准确读取 usage.input 获取真实 token 数
 * - 60k tokens 时启动异步 LLM 精简任务
 * - session_before_compact hook 触发时使用缓存结果（零延迟）
 * - 使用 LLM 智能总结，保留关键决策、参数配置、重要结论
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.openclaw = void 0;
exports.default = register;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// ============================
// 配置
// ============================
const DEFAULT_CONFIG = {
    triggerThreshold: 120000, // 触发精简的阈值
    preemptiveThreshold: 60000, // 预精简阈值（提前触发，给 LLM 调用留时间）
    targetTokens: 40000, // 目标 token 数
    preserveRecentTurns: 3, // 强制保留最近N轮对话（防止丢失最新上下文）
    llmEndpoint: '', // LLM API 端点
    llmModel: 'glm-5', // LLM 模型
    llmApiKey: '', // LLM API Key
    cacheTimeout: 300000 // 缓存有效期（5分钟）
};
let config = DEFAULT_CONFIG;
/**
 * 从 transcript 最后一条记录读取 usage 字段
 * 这是最准确的 token 计数方式
 */
async function readSessionUsage(sessionId) {
    const storePath = process.env.OPENCLAW_STORE_PATH || '/root/.openclaw';
    const transcriptPath = path.join(storePath, 'agents', 'main', 'sessions', `${sessionId}.jsonl`);
    try {
        const content = await fs.promises.readFile(transcriptPath, 'utf-8');
        const lines = content.trim().split('\n');
        // 从最后一行往前找 usage 字段
        for (let i = lines.length - 1; i >= 0; i--) {
            try {
                const json = JSON.parse(lines[i]);
                if (json.usage && typeof json.usage.input === 'number') {
                    return json.usage;
                }
            }
            catch { }
        }
        return null;
    }
    catch (err) {
        console.log(`[context-optimizer] readSessionUsage error:`, err);
        return null;
    }
}
/**
 * 读取完整 transcript 内容
 */
async function readSessionTranscript(sessionId) {
    const storePath = process.env.OPENCLAW_STORE_PATH || '/root/.openclaw';
    const transcriptPath = path.join(storePath, 'agents', 'main', 'sessions', `${sessionId}.jsonl`);
    try {
        return await fs.promises.readFile(transcriptPath, 'utf-8');
    }
    catch {
        return '';
    }
}
/**
 * 解析 transcript 中的消息
 */
function parseTranscriptMessages(content) {
    if (!content)
        return [];
    const lines = content.trim().split('\n');
    const messages = [];
    for (const line of lines) {
        if (!line.trim())
            continue;
        try {
            const json = JSON.parse(line);
            if (json.message) {
                messages.push(json.message);
            }
        }
        catch { }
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
function extractTextFromContent(content) {
    if (!content)
        return '';
    if (typeof content === 'string') {
        return content;
    }
    if (Array.isArray(content)) {
        const parts = [];
        for (const block of content) {
            if (!block)
                continue;
            if (block.type === 'text' && typeof block.text === 'string') {
                parts.push(block.text);
            }
            else if (block.type === 'toolCall') {
                parts.push(block.name || '');
                if (block.arguments) {
                    try {
                        parts.push(typeof block.arguments === 'string'
                            ? block.arguments
                            : JSON.stringify(block.arguments));
                    }
                    catch { }
                }
            }
            else if (block.type === 'toolResult') {
                if (typeof block.content === 'string') {
                    parts.push(block.content);
                }
                else if (Array.isArray(block.content)) {
                    parts.push(extractTextFromContent(block.content));
                }
            }
        }
        return parts.join(' ');
    }
    // 其他情况，尝试 JSON 序列化
    try {
        return JSON.stringify(content);
    }
    catch {
        return '';
    }
}
/**
 * 分割消息：最近N轮 vs 历史
 * "一轮" = 用户消息 + 助手回复（成对）
 */
function splitRecentMessages(messages, preserveTurns) {
    if (preserveTurns <= 0 || messages.length === 0) {
        return { recent: [], history: messages };
    }
    // 从后往前找，识别"轮"
    // 一轮 = 用户消息 + 后续的助手/工具消息（直到下一个用户消息）
    const recent = [];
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
function quickEstimate(messages) {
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
function getLLMConfig() {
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
    // 默认：从 openclaw.json 读取 Ark（火山引擎）API
    try {
        const configPath = require('path').join(process.env.HOME || '/root', '.openclaw/openclaw.json');
        const raw = require('fs').readFileSync(configPath, 'utf-8');
        const fullConfig = JSON.parse(raw);
        const arkConfig = fullConfig.models?.providers?.arkcode || {};
        const arkEndpoint = arkConfig.baseUrl || 'https://ark.cn-beijing.volces.com/api/coding/v3';
        const arkKey = arkConfig.apiKey || '';
        const rawModel = config.llmModel || 'glm-5';
        const arkModel = rawModel.includes('/') ? rawModel.split('/').pop() : rawModel;
        return {
            endpoint: arkEndpoint,
            model: arkModel,
            apiKey: arkKey
        };
    } catch (_a) {
        return {
            endpoint: 'https://ark.cn-beijing.volces.com/api/coding/v3',
            model: 'deepseek-v4-flash',
            apiKey: ''
        };
    }
}
async function callLLM(messages, config, preserveTurns = 3) {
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
        return `${role} ${content.substring(0, 800)}`; // 增加每条消息的截取长度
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
async function llmSummarize(messages, preserveTurns = 3) {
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
    }
    catch (err) {
        console.log(`[context-optimizer] LLM call failed:`, err);
        return fallbackSummary(messages);
    }
}
// 备用：规则-based 摘要（LLM 失败时）
function fallbackSummary(messages) {
    const keyPoints = [];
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
        }
        else if (msg.role === 'assistant' && content.length > 20) {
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
const optimizationCache = new Map();
// ============================
// P1-1 压缩可回溯：source 指针（根因可追溯）
// 触发场景：session_before_compact 压缩发生时
// 触发节点：sessionBeforeCompactHandler 的返回点（缓存命中 + 同步精简）
// 原则：只加溯源头部，不改动任何精简逻辑；不写审计账本（由 audit-trail-plugin 记录，避免重复）
// ============================
function buildSourceHeader(sessionId, sessionFile, historyCount, recentCount, tokensBefore) {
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

// ============================
// Hooks
// ============================
let hookRegistered = false;
/**
 * 从 context 中提取正确的 sessionId
 */
function extractSessionId(ctx) {
    // 尝试多种可能的路径
    return ctx?.sessionId
        || ctx?.session?.id
        || ctx?.sessionKey
        || null;
}
/**
 * before_prompt_build: 监控并启动异步精简
 */
async function beforePromptBuildHandler(event, ctx) {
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
    // 读取真实 token 数（从 usage 字段）
    const usage = await readSessionUsage(actualSessionId);
    let currentTokens;
    if (usage) {
        currentTokens = usage.input;
        console.log(`[context-optimizer] before_prompt_build: ${currentTokens} tokens (from usage.input)`);
    }
    else {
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
    }
}
/**
 * session_before_compact: 使用缓存结果或同步精简
 */
async function sessionBeforeCompactHandler(event, ctx) {
    const sessionId = extractSessionId(ctx) || event?.sessionId;
    console.log(`[context-optimizer] session_before_compact triggered for session: ${sessionId}`);
    if (!sessionId) {
        console.log('[context-optimizer] No sessionId, skipping');
        return null;
    }
    // 检查缓存
    const cached = optimizationCache.get(sessionId);
    if (cached && Date.now() - cached.timestamp < config.cacheTimeout) {
        console.log(`[context-optimizer] ✅ Using cached LLM summary (零延迟, ${cached.summary.length} chars)`);
        optimizationCache.delete(sessionId);
        // P1-1: 给摘要加 source 指针（来源文件 + 压缩范围），确保可回溯
        const sourceHeader = buildSourceHeader(sessionId, event?.sessionFile, cached.messageCount, config.preserveRecentTurns, cached.tokensBefore);
        const summaryWithSource = sourceHeader + cached.summary;
        return {
            compaction: {
                summary: summaryWithSource,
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
    // P1-1: 给摘要加 source 指针
    const sourceHeader = buildSourceHeader(sessionId, event?.sessionFile, (messages || []).length, config.preserveRecentTurns, event?.preparation?.tokensBefore);
    const summaryWithSource = sourceHeader + summary;
    return {
        compaction: {
            summary: summaryWithSource,
            tokensBefore: event?.preparation?.tokensBefore
        }
    };
}
// ============================
// 插件注册
// ============================
function register(api) {
    console.log('[context-optimizer] register() called');
    if (!api || typeof api.on !== 'function') {
        console.log('[context-optimizer] ERROR: api.on not available');
        return;
    }
    if (hookRegistered) {
        console.log('[context-optimizer] Already registered, skipping');
        return;
    }
    // 合并配置
    if (api.config) {
        config = { ...DEFAULT_CONFIG, ...api.config };
    }
    // Fallback: 如果 llmModel 未显式配置，从 openclaw.json 读取 agents.defaults.model
    console.log(`[context-optimizer] DEBUG llmModel=${config.llmModel}, DEFAULT=${DEFAULT_CONFIG.llmModel}, cond=${!config.llmModel || config.llmModel === DEFAULT_CONFIG.llmModel}`);
    if (!config.llmModel || config.llmModel === DEFAULT_CONFIG.llmModel) {
        try {
            const configPath = path.join(process.env.HOME || '/root', '.openclaw/openclaw.json');
            const raw = fs.readFileSync(configPath, 'utf-8');
            const fullConfig = JSON.parse(raw);
            const defaultModel = fullConfig.agents?.defaults?.model;
            if (defaultModel && typeof defaultModel === 'string') {
                config.llmModel = defaultModel;
                console.log(`[context-optimizer] llmModel: fallback to agents.defaults.model (${defaultModel})`);
            }
        } catch (err) {
            console.log('[context-optimizer] Failed to read agents.defaults.model, using configured value');
        }
    }
    // 允许通过环境变量覆盖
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
        hookRegistered = true;
        console.log('[context-optimizer] ✅ All hooks registered successfully (v4.0)');
    }
    catch (err) {
        console.log('[context-optimizer] ❌ ERROR registering hooks:', err);
    }
}
exports.openclaw = {
    id: 'context-optimizer',
    name: 'Context Optimizer',
    version: '4.0.0'
};
