"use strict";
/**
 * Recovery Plugin v1.0
 *
 * 主动恢复插件 - 检测 compaction 并恢复任务
 *
 * 功能：
 * 1. 启动时检测 compaction（<summary> 标签）
 * 2. 读取 working-buffer.md + SESSION-STATE.md
 * 3. 推送恢复消息到钉钉
 *
 * 基于 proactive-agent v3.1.0 的 Compaction Recovery 协议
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
exports.openclaw = exports.tools = void 0;
exports.default = register;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// ============================
// 配置
// ============================
const WORKSPACE_PATH = process.env.OPENCLAW_WORKSPACE || '/root/.openclaw/workspace';
const SESSION_STATE_FILE = path.join(WORKSPACE_PATH, 'SESSION-STATE.md');
const WORKING_BUFFER_FILE = path.join(WORKSPACE_PATH, 'memory', 'working-buffer.md');
const MEMORY_DIR = path.join(WORKSPACE_PATH, 'memory');
// 用户钉钉 ID
const DINGTALK_USER_ID = '132028256339857868';
// ============================
// 工具函数
// ============================
function getLogger() {
    return {
        info: (msg) => console.log(`[recovery-plugin] ${msg}`),
        error: (msg) => console.error(`[recovery-plugin] ERROR: ${msg}`),
        debug: (msg) => console.log(`[recovery-plugin] DEBUG: ${msg}`),
        warn: (msg) => console.warn(`[recovery-plugin] WARN: ${msg}`)
    };
}
/**
 * 获取今天的 memory 文件路径
 */
function getTodayMemoryFile() {
    const today = new Date().toISOString().split('T')[0];
    return path.join(MEMORY_DIR, `${today}.md`);
}
/**
 * 获取昨天的 memory 文件路径
 */
function getYesterdayMemoryFile() {
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
    return path.join(MEMORY_DIR, `${yesterday}.md`);
}
/**
 * 安全读取文件
 */
async function safeReadFile(filePath) {
    try {
        return await fs.promises.readFile(filePath, 'utf-8');
    }
    catch {
        return '';
    }
}
/**
 * 解析 SESSION-STATE.md 提取当前任务
 */
function parseSessionState(content) {
    const result = {
        status: 'IDLE',
        task: '',
        progress: [],
        decisions: []
    };
    if (!content)
        return result;
    // 提取状态（兼容 `**Status**: X` 与 `**Status:** X` 两种格式，前者优先）
    const statusMatch = content.match(/\*\*Status\*\*:\s*(\w+)/) || content.match(/\*\*Status:\*\*\s*(\w+)/);
    if (statusMatch) {
        result.status = statusMatch[1];
    }
    // 提取任务描述（兼容 `**Task**: xxx` 与 `**Task:** xxx` 两种格式，前者优先）
    const taskMatch = content.match(/\*\*Task\*\*:\s*(.+)/) || content.match(/\*\*Task:\*\*\s*(.+)/);
    if (taskMatch) {
        result.task = taskMatch[1].trim();
    }
    // 提取进度
    const progressMatch = content.match(/### Progress\n([\s\S]*?)(?=\n###|$)/);
    if (progressMatch) {
        const lines = progressMatch[1].split('\n').filter(l => l.trim().startsWith('-'));
        result.progress = lines.map(l => l.trim());
    }
    // 提取决策
    const decisionsMatch = content.match(/### Key Decisions\n([\s\S]*?)(?=\n###|$)/);
    if (decisionsMatch) {
        const text = decisionsMatch[1].trim();
        if (text && !text.includes('_None yet')) {
            result.decisions = text.split('\n').filter(l => l.trim()).map(l => l.trim());
        }
    }
    return result;
}
// ============================
// 重启通知
// ============================
async function updateSessionState(updates) {
    const logger = getLogger();
    try {
        let content = await safeReadFile(SESSION_STATE_FILE);
        const now = new Date().toISOString();
        // 更新状态
        if (updates.status) {
            content = content.replace(/\*\*Status:\*\*\s*\w+/, `**Status:** ${updates.status}`);
        }
        // 更新任务描述
        if (updates.task !== undefined) {
            if (content.includes('_No active task_')) {
                content = content.replace(/_No active task_/, updates.task);
            }
            else {
                content = content.replace(/### Task Description\n[\s\S]*?(?=\n###)/, `### Task Description\n${updates.task}\n`);
            }
        }
        // 更新最后同步时间
        content = content.replace(/_Last sync:.*_/, `_Last sync: ${now}_`);
        // 更新开始时间（如果状态变为 ACTIVE）
        if (updates.status === 'ACTIVE') {
            content = content.replace(/\*\*Started:\*\*\s*$/, `**Started:** ${now.split('T')[0]}`);
        }
        await fs.promises.writeFile(SESSION_STATE_FILE, content, 'utf-8');
        logger.debug('SESSION-STATE.md updated');
    }
    catch (err) {
        logger.error(`Failed to update SESSION-STATE.md: ${err}`);
    }
}
/**
 * 追加到 working buffer
 */
async function appendToWorkingBuffer(role, message) {
    const logger = getLogger();
    try {
        let content = await safeReadFile(WORKING_BUFFER_FILE);
        const now = new Date().toISOString();
        const timestamp = now.replace('T', ' ').substring(0, 19);
        // 检查状态，如果是 INACTIVE 则激活
        if (content.includes('**Status:** INACTIVE')) {
            content = content.replace(/(\*\*Status:\*\*\s*)INACTIVE/, '$1ACTIVE');
            content = content.replace(/(\*\*Started:\*\*\s*)$/, `$1${timestamp}`);
        }
        // 追加条目
        const entry = `- [${timestamp}] ${role}: ${message.substring(0, 200)}${message.length > 200 ? '...' : ''}`;
        // 在 "---_Buffer initialized" 前插入
        const insertPoint = content.lastIndexOf('\n---\n_Buffer initialized');
        if (insertPoint > 0) {
            content = content.slice(0, insertPoint) + '\n' + entry + '\n' + content.slice(insertPoint);
        }
        else {
            // 备用：追加到末尾
            content = content + '\n' + entry;
        }
        await fs.promises.writeFile(WORKING_BUFFER_FILE, content, 'utf-8');
        logger.debug('Working buffer appended');
    }
    catch (err) {
        logger.error(`Failed to append to working buffer: ${err}`);
    }
}
// ============================
// 意图识别
// ============================
const INTENT_SCRIPT = path.join(__dirname, 'scripts', 'intent-analyzer.sh');
const INTENT_PENDING_FILE = path.join(WORKSPACE_PATH, '.intent-pending.json');
const INTENT_CLARIFICATION_FILE = path.join(WORKSPACE_PATH, '.intent-clarification.json');

/**
 * 获取当前会话文件路径
 * 从 evn 文件读取 session 文件路径，或通过进程找出
 */
function getSessionFilePath() {
    const SESSION_DIR = '/root/.openclaw/agents/main/sessions';
    try {
        // 找最新修改的 .jsonl 文件（当前活跃会话）
        const fs = require('fs');
        const files = fs.readdirSync(SESSION_DIR)
            .filter(f => f.endsWith('.jsonl') && !f.includes('.reset.') && !f.includes('.deleted.') && !f.endsWith('.lock'))
            .map(f => ({
                name: f,
                mtime: fs.statSync(SESSION_DIR + '/' + f).mtimeMs
            }))
            .sort((a, b) => b.mtime - a.mtime);
        if (files.length > 0) {
            return SESSION_DIR + '/' + files[0].name;
        }
    } catch (err) {
        getLogger().error(`getSessionFilePath failed: ${err.message}`);
    }
    return null;
}

/**
 * 从 session JSONL 文件中提取上轮对话上下文
 * 返回 { prevUser: string, prevAI: string }
 */
function extractSessionContext(sessionFile, currentMessage) {
    const result = { prevUser: '', prevAI: '' };
    if (!sessionFile) return result;

    try {
        const content = fs.readFileSync(sessionFile, 'utf-8');
        const lines = content.trim().split('\n').filter(Boolean);

        // 从后往前找，跳过 toolCall/toolResult 消息
        let lastUser = '';
        let lastAssistant = '';
        let foundUser = false;
        let foundAssistant = false;

        for (let i = lines.length - 1; i >= 0; i--) {
            try {
                const msg = JSON.parse(lines[i]);
                if (msg.type !== 'message' || !msg.message) continue;

                const role = msg.message.role;
                const content = msg.message.content;

                if (role === 'user' && !foundUser) {
                    const texts = (Array.isArray(content) ? content : [])
                        .filter(c => c.type === 'text')
                        .map(c => c.text)
                        .join('\n');
                    if (texts) {
                        // 清理 metadata 包裹
                        const cleaned = cleanUserMessage(texts);
                        // 跳过当前消息（避免自指 → 当前消息不应该作为"上轮对话"）
                        // 修复：两边都清理 metadata 后再比较，确保格式一致
                        const currentCleaned = (currentMessage || '').trim();
                        const isCurrentMessage = (
                            // 严格比较（清理后完全相同）
                            (currentMessage && cleaned === currentCleaned) ||
                            // 宽松比较：当前消息包含清理后的文本，或清理后的文本包含当前消息
                            (currentMessage && (
                                currentCleaned.includes(cleaned) ||
                                cleaned.includes(currentCleaned)
                            ))
                        );
                        if (isCurrentMessage) {
                            getLogger().debug(`extractSessionContext: skipped current message (match type: ${cleaned === currentCleaned ? 'exact' : 'fuzzy'})`);
                            continue;
                        }
                        lastUser = cleaned;
                        foundUser = true;
                    }
                } else if (role === 'assistant' && !foundAssistant) {
                    const texts = (Array.isArray(content) ? content : [])
                        .filter(c => c.type === 'text')
                        .map(c => c.text)
                        .join('\n');
                    if (texts) {
                        lastAssistant = texts;
                        foundAssistant = true;
                    }
                }

                if (foundUser && foundAssistant) break;
            } catch {}
        }

        result.prevUser = lastUser;
        result.prevAI = lastAssistant;
    } catch (err) {
        getLogger().error(`extractSessionContext failed: ${err.message}`);
    }

    return result;
}

/**
 * 清理用户消息中的 metadata 包裹
 * 移除 "Conversation info (untrusted metadata):" 和 "Sender (untrusted metadata):" 等前缀
 */
function cleanUserMessage(text) {
    // 找到最后一个 ``` 代码块后的内容，或找到 "Sender (untrusted metadata):\n```json\n{...}\n```" 后的内容
    // 先尝试移除完整的 metadata 块
    let cleaned = text.replace(/Conversation info \(untrusted metadata\):\n```json\n[\s\S]*?\n```\n\nSender \(untrusted metadata\):\n```json\n[\s\S]*?\n```\n+/g, '');
    // 如果清理后为空，说明 metadata 格式有变化，尝试直接取最后一段
    if (!cleaned.trim()) {
        // 取最后两个 ``` 之间的内容，或取最后一个 ``` 之后的内容
        const lastTick = text.lastIndexOf('```');
        if (lastTick >= 0) {
            cleaned = text.substring(lastTick + 3).trim();
            // 去掉开头的 json 标记
            cleaned = cleaned.replace(/^json\n/, '');
        } else {
            cleaned = text;
        }
    }
    return cleaned.trim();
}

/**
 * 检查用户上一条消息是否包含重启授权
 * 读 session 文件，找到最后一条用户消息，检查是否包含"重启"等关键词
 * 这是代码级硬约束：AI 无法伪造 session 文件中的用户消息
 */
function checkUserApprovedRestart() {
    try {
        const sessionFile = getSessionFilePath();
        if (!sessionFile) return false;

        const content = fs.readFileSync(sessionFile, 'utf-8');
        const lines = content.trim().split('\n').filter(Boolean);

        // 从后往前找，检查所有用户消息
        // 只要有一条包含重启授权，就认为已授权
        for (let i = lines.length - 1; i >= 0; i--) {
            try {
                const msg = JSON.parse(lines[i]);
                if (msg.type !== 'message' || !msg.message) continue;
                if (msg.message.role !== 'user') continue;

                const content = msg.message.content;
                const texts = (Array.isArray(content) ? content : [])
                    .filter(c => c.type === 'text')
                    .map(c => c.text)
                    .join('\n');

                if (!texts) continue;

                // 清理 metadata 包裹，提取纯用户消息
                const cleaned = cleanUserMessage(texts);

                // 检查是否包含重启授权
                const hasRestart = /重启|restart|重新启动/i.test(cleaned);
                const isShort = cleaned.length <= 30;
                const isExplicit = /^(好的|可以|重启|是|行|嗯|好)\s*(重启|restart)?$/i.test(cleaned.trim());
                const isAuthorizing = /授权.*重启|同意.*重启|执行.*重启|要求.*重启|我要重启/i.test(cleaned);

                if (hasRestart && (isShort || isExplicit || isAuthorizing)) {
                    return true;
                }
                // 继续往前找，不在此处返回 false
            } catch {}
        }
    } catch (err) {
        getLogger().error(`checkUserApprovedRestart failed: ${err.message}`);
    }
    return false;
}

/**
 * 调用 intent-analyzer 脚本分析用户意图
 * 传入当前消息 + 上轮对话上下文
 */
async function analyzeIntent(message, sessionKey) {
    const logger = getLogger();
    try {
        // 读取上轮对话上下文
        const sessionFile = getSessionFilePath();
        const ctx = extractSessionContext(sessionFile, message);

        // 构建输入：用临时文件传递，避免 shell 转义问题
        const input = `${ctx.prevUser || '（无）'}\n---\n${ctx.prevAI || '（无）'}\n---\n${message}`;
        logger.debug(`Context injected - prevUser: ${(ctx.prevUser || '（无）').substring(0, 100)}`);
        logger.debug(`Context injected - prevAI: ${(ctx.prevAI || '（无）').substring(0, 100)}`);
        const tmpFile = '/tmp/intent-analyzer-input-' + Date.now() + '.txt';
        fs.writeFileSync(tmpFile, input, 'utf-8');

        const { execSync } = require('child_process');
        const result = execSync(`"${INTENT_SCRIPT}" < "${tmpFile}"`, {
            encoding: 'utf-8',
            timeout: 15000
        });

        // 清理临时文件
        try { fs.unlinkSync(tmpFile); } catch {}

        const parsed = JSON.parse(result.trim());
        logger.debug(`Intent analysis: ${JSON.stringify(parsed)}`);
        return parsed;
    } catch (err) {
        // 脚本失败，兜底放行
        logger.error(`Intent analysis failed: ${err.message || err}`);
        return { intent: 'clear', action: 'none' };
    }
}

/**
 * 清除意图待处理状态（用于当前会话）
 */
async function clearIntentPending(sessionKey) {
    try {
        const pendingFile = INTENT_PENDING_FILE;
        if (fs.existsSync(pendingFile)) {
            const data = JSON.parse(await fs.promises.readFile(pendingFile, 'utf-8'));
            if (data.sessionKey === sessionKey) {
                await fs.promises.unlink(pendingFile).catch(() => {});
                getLogger().debug('Intent pending cleared');
            }
        }
    } catch {
        // ignore
    }
}

// ============================
// 重启通知
// ============================
/**
 * 重启前保存重启原因到 sentinel 文件
 */
async function saveRestartReason(reason, taskContext) {
    const sentinelPath = path.join(WORKSPACE_PATH, '.restart-reason.json');
    try {
        await fs.promises.writeFile(sentinelPath, JSON.stringify({
            reason,
            task: taskContext,
            timestamp: new Date().toISOString()
        }), 'utf-8');
    }
    catch (err) {
        getLogger().error(`Failed to save restart reason: ${err}`);
    }
}
/**
 * 读取重启原因并清除 sentinel
 */
/**
 * 验证 .restart-reason.json 字段完整性
 * 返回 { valid: boolean, missing: string[] }
 */
function validateRestartReason(data) {
    const requiredFields = ['rootCause', 'alternativesConsidered', 'whyRestart', 'verified'];
    const missing = [];
    for (const field of requiredFields) {
        const val = data[field];
        if (!val || (typeof val === 'string' && !val.trim()) || (Array.isArray(val) && val.length === 0)) {
            missing.push(field);
        }
    }
    return {
        valid: missing.length === 0,
        missing
    };
}

async function readAndClearRestartReason() {
    const sentinelPath = path.join(WORKSPACE_PATH, '.restart-reason.json');
    try {
        const content = await fs.promises.readFile(sentinelPath, 'utf-8');
        const data = JSON.parse(content);
        await fs.promises.unlink(sentinelPath).catch(() => { });
        return {
            reason: data.reason || null,
            rootCause: data.rootCause || null,
            alternativesConsidered: data.alternativesConsidered || null,
            whyRestart: data.whyRestart || null,
            verified: data.verified || null,
            task: data.task || null
        };
    }
    catch {
        return { reason: null, rootCause: null, alternativesConsidered: null, whyRestart: null, verified: null, task: null };
    }
}
/**
 * 获取钉钉 access token
 */
let _cachedToken = null;
let _tokenExpire = 0;
let _dtClientId = '';
let _dtClientSecret = '';
async function getDingTalkToken() {
    if (_cachedToken && Date.now() < _tokenExpire - 300000)
        return _cachedToken;
    try {
        const configPath = path.join(process.env.HOME || '/root', '.openclaw', 'openclaw.json');
        const config = JSON.parse(await fs.promises.readFile(configPath, 'utf-8'));
        const dt = config.channels?.ddingtalk || {};
        _dtClientId = dt.clientId;
        _dtClientSecret = dt.clientSecret;
        if (!_dtClientId || !_dtClientSecret) {
            throw new Error(`DingTalk credentials not found in ${configPath}`);
        }
        const res = await fetch('https://api.dingtalk.com/v1.0/oauth2/accessToken', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ appKey: _dtClientId, appSecret: _dtClientSecret })
        });
        if (!res.ok) {
            const text = await res.text();
            throw new Error(`Token API returned ${res.status}: ${text.substring(0, 200)}`);
        }
        const data = await res.json();
        if (!data.accessToken) {
            throw new Error(`Token API response missing accessToken: ${JSON.stringify(data)}`);
        }
        _cachedToken = data.accessToken;
        _tokenExpire = Date.now() + (data.expireIn || 7200) * 1000;
        return _cachedToken;
    }
    catch (err) {
        throw new Error(`getDingTalkToken failed: ${err.message || err}`);
    }
}
/**
 * 通过钉钉 API 发送 markdown 消息
 */
async function sendDingTalkMessage(text, logger, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            logger.info(`Getting DingTalk token (attempt ${attempt}/${retries})...`);
            const token = await getDingTalkToken();
            logger.info(`Token obtained, sending message to ${DINGTALK_USER_ID}...`);
            const res = await fetch('https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-acs-dingtalk-access-token': token
                },
                body: JSON.stringify({
                    robotCode: _dtClientId,
                    userIds: [DINGTALK_USER_ID],
                    msgKey: 'sampleMarkdown',
                    msgParam: JSON.stringify({ title: '🔔 系统通知', text })
                })
            });
            const body = await res.text();
            logger.info(`DingTalk API response status=${res.status}, body=${body.substring(0, 300)}`);
            if (!res.ok) {
                throw new Error(`DingTalk API returned ${res.status}: ${body.substring(0, 200)}`);
            }
            const data = JSON.parse(body);
            if (data.processQueryKey) {
                logger.info('DingTalk message sent successfully');
                return;
            }
            else {
                logger.error(`DingTalk send unexpected response: ${body.substring(0, 300)}`);
                return;
            }
        }
        catch (err) {
            if (attempt < retries) {
                const delay = attempt * 2000;
                logger.warn(`sendDingTalkMessage attempt ${attempt} failed: ${err.message || err}, retrying in ${delay}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            }
            else {
                logger.error(`sendDingTalkMessage error after ${retries} attempts: ${err.message || err}`);
                if (err.stack) {
                    logger.error(`Stack: ${err.stack.substring(0, 500)}`);
                }
            }
        }
    }
}
// ============================
// P0-2 审计账本双源校验（不影响原恢复路径）
// 触发场景：gateway_start 时，对"快照(SESSION-STATE.md)"做交叉校验
// 触发节点：gateway_start（在 sendRestartNotification 之后追加，失败不影响原逻辑）
// 降级策略：审计账本缺失/为空 → 跳过校验，走原快照路径，不阻塞恢复
// ============================
const AUDIT_DIR = path.join(WORKSPACE_PATH, 'memory', 'audit');

/**
 * 读取最近 N 天审计账本，按时间排序返回事件列表。
 * 独立实现（不依赖 audit-trail-plugin 内部模块，保持插件解耦）。
 */
async function readAuditRecent(days = 2, limit = 300) {
    const files = [];
    for (let i = 0; i < days; i++) {
        const d = new Date(Date.now() - i * 86400000);
        const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        files.push(path.join(AUDIT_DIR, `${day}.jsonl`));
    }
    const events = [];
    for (const f of files) {
        try {
            const raw = await fs.promises.readFile(f, 'utf-8');
            for (const line of raw.split('\n')) {
                if (!line.trim()) continue;
                try { events.push(JSON.parse(line)); } catch { /* 容忍单行损坏 */ }
            }
        } catch { /* 文件不存在/不可读 → 跳过 */ }
    }
    events.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    return events.slice(-limit);
}

/**
 * 兼容读取 SESSION-STATE.md 的状态。
 * 兼容 `**Status:** X`（冒号在星号内）与 `**Status**: X`（冒号在星号外）两种格式。
 * 说明：parseSessionState 已做同样兼容修复（2026-08-16），此处独立实现保持解耦，
 *       二者逻辑一致，互不依赖。
 */
async function readSessionStatus() {
    const content = await safeReadFile(SESSION_STATE_FILE);
    const m = content.match(/\*\*Status:\*\*\s*(\w+)/) || content.match(/\*\*Status\*\*:\s*(\w+)/);
    return m ? m[1] : 'UNKNOWN';
}

/**
 * 从账本重建最近工具操作，并与 SESSION-STATE.md 交叉校验。
 * 结果仅在"不一致"时推送到钉钉，避免每次重启都打扰用户。
 */
async function auditCrossCheck(api, logger) {
    const events = await readAuditRecent();
    if (events.length === 0) {
        logger.info('auditCrossCheck: 审计账本为空或不存在，跳过（降级到原快照路径）');
        return;
    }
    // 重建最近工具操作（tool/call + 对应 tool/result）
    const toolEvents = events.filter(e => e.type === 'tool/call' || e.type === 'tool/result');
    const recentOps = [];
    const recentToolEvents = toolEvents.slice(-6); // 最多取 3 组（每组 call+result 两条）
    for (const e of recentToolEvents) {
        if (e.type === 'tool/call') {
            recentOps.push(`- 🔧 调用 ${e.toolName}：${(e.paramsSummary || '').slice(0, 120)}`);
        } else if (e.type === 'tool/result') {
            recentOps.push(`  ↳ ${e.ok ? '✅ 成功' : '❌ 失败'}${e.error ? ': ' + String(e.error).slice(0, 80) : ''}（${e.durationMs || '?'}ms）`);
        }
    }
    // 交叉校验：账本是否存在"有调用无结果"的未完成操作
    const callIds = new Set();
    for (const e of toolEvents) if (e.type === 'tool/call') callIds.add(`${e.runId || ''}:${e.toolCallId || ''}`);
    for (const e of toolEvents) if (e.type === 'tool/result') callIds.delete(`${e.runId || ''}:${e.toolCallId || ''}`);
    const pendingOps = Array.from(callIds).filter(Boolean).length;
    const snapshotStatus = await readSessionStatus();
    const snapshotIdle = snapshotStatus === 'IDLE' || snapshotStatus === 'UNKNOWN';
    const inconsistent = pendingOps > 0 && snapshotIdle;

    if (!inconsistent) {
        logger.info(`auditCrossCheck: CONSISTENT（未完成工具调用=${pendingOps}，快照=${snapshotStatus}），最近操作 ${recentOps.length} 条`);
        return;
    }
    logger.warn(`auditCrossCheck: INCONSISTENT - 账本有 ${pendingOps} 个未完成工具调用，但快照状态为 ${snapshotStatus}`);
    try {
        await sendDingTalkMessage(
            '⚠️ **审计账本与状态快照不一致**\n\n' +
            `审计账本显示有 **${pendingOps} 个未完成的工具调用**，但 SESSION-STATE.md 状态为 ${snapshotStatus}。\n\n` +
            `最近操作：\n${recentOps.join('\n') || '（无）'}\n\n` +
            `> 建议核对是否需要恢复任务。`,
            logger
        );
    } catch (e) {
        logger.error(`auditCrossCheck notify failed: ${e.message}`);
    }
}

/**
 * 发送重启成功通知
 */
async function sendRestartNotification(api, logger) {
    try {
        const { reason, rootCause, alternativesConsidered, whyRestart, verified, task } = await readAndClearRestartReason();
        let message;
        if (task && task.task) {
            message = `✅ **重启成功**\n\n` +
                `**原因：** ${reason || '未指定'}\n\n` +
                `**根因：** ${rootCause || '—'}\n\n` +
                `**不重启方案：** ${Array.isArray(alternativesConsidered) ? alternativesConsidered.join('、') : alternativesConsidered || '—'}\n\n` +
                `**重启必要性：** ${whyRestart || '—'}\n\n` +
                `**已验证：** ${verified || '—'}\n\n` +
                `**当前任务：** ${task.task}\n` +
                `**状态：** ${task.status}\n\n` +
                `> 需要我现在继续之前的任务吗？`;
        }
        else if (reason) {
            message = `✅ **重启成功**\n\n` +
                `**原因：** ${reason}\n\n` +
                `**根因：** ${rootCause || '—'}\n\n` +
                `**不重启方案：** ${Array.isArray(alternativesConsidered) ? alternativesConsidered.join('、') : alternativesConsidered || '—'}\n\n` +
                `**重启必要性：** ${whyRestart || '—'}\n\n` +
                `**已验证：** ${verified || '—'}\n\n` +
                `> 需要我现在继续工作吗？`;
        }
        else {
            message = `✅ **重启成功**\n\n需要我现在继续工作吗？`;
        }
        await sendDingTalkMessage(message, logger);
    }
    catch (err) {
        logger.error(`sendRestartNotification failed: ${err.message || err}`);
        logger.error(`Stack: ${err.stack || 'no stack'}`);
    }
}
// ============================
// 插件注册
// ============================
// ============================================
// ============================================

function register(api) {
    const logger = getLogger();
    logger.info('register() called');
    
    // ==========================================
    // ==========================================
    
    if (!api || typeof api.on !== 'function') {
        logger.error('api.on not available');
        return;
    }
    try {
        // ==========================================
        // P2 (2026-08-27): 超时未回复监控 —— 不无限沉默
        // 触发场景：用户消息进入后 agent 因 LLM 限流/卡顿长时间无回复（如 8/27 14:13 二十多分钟无响应）
        // 触发节点：before_dispatch 记录 → setInterval 每60s检查 → 超过阈值发钉钉提示 → agent_end 清除
        // 阈值：180s（可通过环境变量 RECOVERY_STALL_NOTIFY_MS 覆盖）
        // ==========================================
        const pendingStalls = new Map();   // sessionKey -> { ts, notified }
        const STALL_NOTIFY_MS = Number(process.env.RECOVERY_STALL_NOTIFY_MS) || 180000;
        const STALL_TICK_MS = 60000;
        let stallTimer = null;

        // 注册 gateway_stop hook - 检测是否授权重启
        api.on('gateway_stop', async () => {
            // P2: 清理超时监控定时器（避免残留）
            if (stallTimer) { clearInterval(stallTimer); stallTimer = null; }
            // 检查主 Gateway 进程是否仍在运行
            // 如果主进程还在，说明这只是子进程退出（如 cron 触发的 message send），不是真正的重启
            try {
                const { execSync } = require('child_process');
                const result = execSync('pgrep -x openclaw-gateway', { encoding: 'utf-8', timeout: 3000 });
                if (result.trim()) {
                    logger.info('gateway_stop: main gateway process still running, this is a child process exit, skipping');
                    return;
                }
            } catch {
                // pgrep 没有找到进程（退出码非0），说明主 Gateway 确实停止了
                logger.info('gateway_stop: main gateway process not found, this is a real shutdown');
            }

            const sentinelPath = path.join(WORKSPACE_PATH, '.restart-reason.json');
            try {
                const content = await fs.promises.readFile(sentinelPath, 'utf-8');
                const data = JSON.parse(content);
                // 文件存在 → 检查字段
                const validation = validateRestartReason(data);
                if (validation.valid) {
                    logger.info('gateway_stop: .restart-reason.json exists and valid, authorized restart');
                } else {
                    logger.warn(`gateway_stop: .restart-reason.json exists but missing fields: ${validation.missing.join(', ')}`);
                    // 字段不完整也算未授权，发告警
                    await sendDingTalkMessage(
                        '⚠️ **检测到异常重启**\n\n' +
                        `${sentinelPath} 存在但缺少必填字段：${validation.missing.join('、')}\n\n` +
                        'AI 可能跳过了完整的思考流程。\n\n' +
                        `缺失字段详情：\n${validation.missing.map(f => `- **${f}**：未填写`).join('\n')}`,
                        logger
                    );
                }
                return;
            } catch {
                // 文件不存在 → AI 未先请求批准就重启了 → 发告警
                logger.info('gateway_stop: .restart-reason.json not found, sending alert...');
                await sendDingTalkMessage(
                    '⚠️ **检测到未授权的 Gateway 重启**\n\n' +
                    'AI 在重启前未记录重启原因，可能跳过了审批流程。\n\n' +
                    '建议检查 AI 是否擅自执行了重启操作。',
                    logger
                );
            }
        });
        logger.info('gateway_stop hook registered');

        // 注册 before_dispatch hook - 意图识别
        api.on('before_dispatch', async (event, ctx) => {
            // 只处理用户消息频道（钉钉）
            if (!event.channel || !event.content) {
                return undefined;
            }

            // P2: 记录待回复消息（新消息进入 → 标记未完成，超时由定时器检测）
            try {
                if (event.sessionKey) {
                    pendingStalls.set(event.sessionKey, { ts: Date.now(), notified: false });
                }
            } catch {}

            // 清除上次的待处理状态（新消息来了，说明上一轮已结束）
            await clearIntentPending(event.sessionKey);

            // 分析意图（传入 sessionKey 用于读取上下文）
            const result = await analyzeIntent(event.content, event.sessionKey);

            if (result.intent === 'unclear') {
                // 意图不明确 → 注入追问
                const clarification = result.clarification || '你想做什么？请具体说明。';
                const modifiedContent = `${event.content}\n\n---\n⚠️ 用户意图不明确，请先确认：**${clarification}**\n\n（请先向用户询问确认，不要执行任何操作）`;

                // 记录待处理状态
                try {
                    await fs.promises.writeFile(INTENT_PENDING_FILE, JSON.stringify({
                        sessionKey: event.sessionKey,
                        intent: 'unclear',
                        clarification,
                        timestamp: new Date().toISOString()
                    }), 'utf-8');
                } catch {}

                return {
                    handled: true,
                    text: modifiedContent
                };
            }

            if (result.intent === 'critical') {
                // 关键操作 → 直接放行，不做任何修改
                // before_tool_call 的会话溯源守卫会处理授权检查
                return undefined;
            }

            // clear/confirmation → 正常放行
            return undefined;
        });
        logger.info('before_dispatch hook registered (intent recognition)');

        // 注册 before_tool_call hook - 拦截未授权重启 + 意图识别拦截
        api.on('before_tool_call', async (event) => {
            // ===== 意图识别拦截：AI 跳过追问直接执行命令 =====
            try {
                if (fs.existsSync(INTENT_PENDING_FILE)) {
                    const pending = JSON.parse(await fs.promises.readFile(INTENT_PENDING_FILE, 'utf-8'));
                    if (pending.intent === 'unclear') {
                        logger.info(`before_tool_call: blocked "${event.toolName}" - intent pending`);
                        return {
                            block: true,
                            blockReason: `❌ 用户意图不明确，请先向用户确认：**${pending.clarification}**\n\n（不要执行任何操作，先回复用户确认问题）`
                        };
                    }
                }
            } catch {}

            // ===== 重启拦截逻辑（纯文件校验链路）=====
            // 授权链路：用户发送"重启" → AI 写 .restart-reason.json → 此处仅校验文件 → 执行重启 → gateway_start 清理文件
            // 2026-08-26 改造：移除原"查询 session 会话"第一层（checkUserApprovedRestart），改为纯文件校验，
            // 规避"授权消息未落盘导致同回合误拦"的时序缺陷（守卫判定只认文件，不依赖会话 flush）
            if (event.toolName === 'exec' && event.params?.command?.includes('openclaw gateway restart')) {
                // 唯一校验层：.restart-reason.json 存在且字段完整才放行
                const sentinelPath = path.join(WORKSPACE_PATH, '.restart-reason.json');
                try {
                    const content = await fs.promises.readFile(sentinelPath, 'utf-8');
                    const data = JSON.parse(content);
                    const validation = validateRestartReason(data);
                    if (!validation.valid) {
                        logger.info(`before_tool_call: blocked restart - missing fields: ${validation.missing.join(', ')}`);
                        return {
                            block: true,
                            blockReason: `❌ ${sentinelPath} 缺少必填字段：**${validation.missing.join('、')}**\n\n请补全后再执行重启。\n\n完整格式：\n\`\`\`json\n{\n  "reason": "重启原因",\n  "rootCause": "根因分析（为什么必须重启，而不是其他方案）",\n  "alternativesConsidered": "已尝试的不重启方案（如：等待下次消息自动生效、脚本热重载等）",\n  "whyRestart": "为什么重启是必要且唯一的解法",\n  "verified": "重启前已验证的内容（如：语法检查通过、本地测试正确）"\n}\n\`\`\``
                        };
                    }
                    // 文件校验通过 → 放行
                    logger.info('before_tool_call: restart authorized (restart-reason.json valid)');
                    return undefined;
                } catch {
                    // 文件不存在或解析失败 → 拦截
                    logger.info('before_tool_call: blocked restart - no .restart-reason.json');
                    return {
                        block: true,
                        blockReason: '❌ 请先写 .restart-reason.json（完整路径：' + sentinelPath + '）再重启。\n\n格式：\n```json\n{\n  \"reason\": \"重启原因\",\n  \"rootCause\": \"根因分析\",\n  \"alternativesConsidered\": \"已尝试的不重启方案\",\n  \"whyRestart\": \"为什么必须重启\",\n  \"verified\": \"重启前已验证的内容\"\n}\n```\n\n写完后再次执行重启命令。'
                    };
                }
            }
            return undefined;
        });
        logger.info('before_tool_call hook registered (restart guard + intent guard)');

        // 注册 gateway_start hook - 重启后自动通知
        api.on('gateway_start', async () => {
            logger.info('gateway_start: sending restart notification...');
            await sendRestartNotification(api, logger);
            // P0-2 新增：审计账本双源校验（不改变原恢复逻辑，失败不影响主流程）
            try {
                await auditCrossCheck(api, logger);
            } catch (e) {
                logger.error(`auditCrossCheck failed (non-blocking): ${e.message}`);
            }
        });
        logger.info('gateway_start hook registered');
        // 注册 agent_end hook - 更新任务状态
        api.on('agent_end', async (event, ctx) => {
            // P2: agent 完成（无论成功与否结束）即清除该会话的待回复标记
            try {
                if (ctx?.sessionKey) pendingStalls.delete(ctx.sessionKey);
            } catch {}
            // 检查是否有任务相关信息
            if (event?.success && ctx?.sessionKey) {
                // 这里可以扩展：检测任务开始/完成
                logger.debug('agent_end: task completed successfully');
            }
        });
        logger.info('agent_end hook registered');

        // P2: 启动超时检查定时器（60s 一次，超过 180s 未回复则通知用户一次）
        stallTimer = setInterval(() => {
            const now = Date.now();
            for (const [sk, entry] of pendingStalls) {
                if (!entry.notified && (now - entry.ts) > STALL_NOTIFY_MS) {
                    entry.notified = true;
                    const secs = Math.round(STALL_NOTIFY_MS / 1000);
                    const msg = `⏳ **处理超时提示**\n\n你刚才的消息处理超过 ${secs} 秒仍未完成，系统可能遇到模型限流或任务繁忙。我正在继续尝试，若长时间无回复请重试或告知我。`;
                    sendDingTalkMessage(msg, logger, 1).catch(() => {});
                    logger.warn(`P2: 会话 ${sk} 处理超时(${secs}s)，已通知用户`);
                }
            }
        }, STALL_TICK_MS);
        if (stallTimer.unref) stallTimer.unref();   // 不阻止进程退出

        logger.info('All hooks registered successfully (v1.0)');
    }
    catch (err) {
        logger.error(`ERROR registering hooks: ${err}`);
    }
}
// 导出工具函数供外部使用
exports.tools = {
    updateSessionState,
    appendToWorkingBuffer,
    parseSessionState
};
exports.openclaw = {
    id: 'recovery-plugin',
    name: 'Recovery Plugin',
    version: '1.0.0',
    description: 'Detect compaction and recover active tasks'
};
