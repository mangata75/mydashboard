/**
 * Cron Guard Plugin v1.0.0
 *
 * 功能: cron 定时任务输出守卫
 * - 检测 cron 任务最终输出异常(thinking-only / 空输出 / 过短中间态)
 * - 即时钉钉告警, 杜绝"静默成功"(系统标记 delivered 但用户未收到有效内容)
 * - autoRescue: thinking-only 场景自动从思考内容提取简报并补发
 *
 * 触发场景: cron 定时任务 agent run 结束时 (agent_end)
 * 触发节点: agent_end hook, 仅处理 ctx.trigger === 'cron' 的运行, 不干扰正常会话
 *
 * 背景(2026-09-04 事故): deepseek-v4-flash 偶发将最终简报全部写入 thinking
 * (reasoning_content), 正式 text 为空 → cron announce 投递空内容,
 * 系统标记 delivered=true 无告警, 用户未收到简报。
 *
 * 注册规范 (对齐 session-mode-plugin v1.6):
 * - 不使用模块级单例短路, register() 每次幂等重绑 hook
 * - 插件热重载时会以新 api 重新调用 register(), 必须重新 api.on 写入新 registry
 */

import * as fs from 'fs';
import * as path from 'path';

// ============================
// 常量
// ============================

const OPENCLAW_HOME = process.env.OPENCLAW_HOME || '/root/.openclaw';
const CONFIG_PATH = path.join(OPENCLAW_HOME, 'openclaw.json');
const AUDIT_DIR = path.join(OPENCLAW_HOME, 'cron', 'guard-audit');

const DEFAULT_CONFIG = {
  enabled: true,
  dingtalkUserId: '132028256339857868',
  minTextLen: 50,
  autoRescue: true,
  // 简报类任务 jobId 白名单: 这些任务启用"简报结构校验"，拒绝英文中间态/无板块内容冒充简报
  briefingJobIds: ['31b78fab-ebe2-48bd-a819-e94d2405313b'],
};

let config = { ...DEFAULT_CONFIG };

// ============================
// 日志
// ============================

function getLogger() {
  return {
    info: (...a: any[]) => console.log('[cron-guard]', ...a),
    warn: (...a: any[]) => console.warn('[cron-guard]', ...a),
    error: (...a: any[]) => console.error('[cron-guard]', ...a),
  };
}

const logger = getLogger();

// ============================
// 审计日志（追加写）
// ============================

async function appendAudit(entry: Record<string, unknown>) {
  try {
    await fs.promises.mkdir(AUDIT_DIR, { recursive: true });
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const file = path.join(AUDIT_DIR, `${day}.jsonl`);
    await fs.promises.appendFile(
      file,
      JSON.stringify({ ts: Date.now(), ...entry }) + '\n',
      'utf-8',
    );
  } catch (err) {
    logger.error(`appendAudit failed: ${(err as Error).message || err}`);
  }
}

// ============================
// 钉钉直发（自包含，不依赖 OpenClaw message 工具）
// 复用 recovery-plugin 已验证的 oToMessages/batchSend 通道
// ============================

let _cachedToken: string | null = null;
let _tokenExpire = 0;
let _dtClientId = '';
let _dtClientSecret = '';

async function getDingTalkToken(): Promise<string> {
  if (_cachedToken && Date.now() < _tokenExpire - 300000) return _cachedToken;
  const raw = await fs.promises.readFile(CONFIG_PATH, 'utf-8');
  const cfg = JSON.parse(raw);
  const dt = cfg.channels?.ddingtalk || {};
  _dtClientId = dt.clientId;
  _dtClientSecret = dt.clientSecret;
  if (!_dtClientId || !_dtClientSecret) {
    throw new Error(`DingTalk credentials not found in ${CONFIG_PATH}`);
  }
  const res = await fetch('https://api.dingtalk.com/v1.0/oauth2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appKey: _dtClientId, appSecret: _dtClientSecret }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token API returned ${res.status}: ${text.substring(0, 200)}`);
  }
  const data = (await res.json()) as any;
  if (!data.accessToken) {
    throw new Error(`Token API response missing accessToken: ${JSON.stringify(data)}`);
  }
  _cachedToken = data.accessToken;
  _tokenExpire = Date.now() + (data.expireIn || 7200) * 1000;
  return _cachedToken;
}

async function sendDingTalkMessage(text: string, title: string, retries = 3): Promise<boolean> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const token = await getDingTalkToken();
      const res = await fetch('https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-acs-dingtalk-access-token': token,
        },
        body: JSON.stringify({
          robotCode: _dtClientId,
          userIds: [config.dingtalkUserId],
          msgKey: 'sampleMarkdown',
          msgParam: JSON.stringify({ title, text }),
        }),
      });
      const body = await res.text();
      if (!res.ok) {
        throw new Error(`DingTalk API returned ${res.status}: ${body.substring(0, 200)}`);
      }
      const data = JSON.parse(body);
      if (data.processQueryKey) {
        logger.info('DingTalk message sent successfully');
        return true;
      }
      logger.warn(`DingTalk send unexpected response: ${body.substring(0, 300)}`);
      return false;
    } catch (err) {
      if (attempt < retries) {
        const delay = attempt * 2000;
        logger.warn(`sendDingTalkMessage attempt ${attempt} failed: ${(err as Error).message || err}, retrying in ${delay}ms...`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        logger.error(`sendDingTalkMessage error after ${retries} attempts: ${(err as Error).message || err}`);
        return false;
      }
    }
  }
  return false;
}

// ============================
// 输出校验核心逻辑
// ============================

interface AssistantScanResult {
  ok: boolean;
  reason?: 'LLM_ERROR' | 'INVALID_BRIEFING' | 'THINKING_ONLY' | 'EMPTY' | 'TOO_SHORT';
  thinking?: string | null;
  text?: string | null;
  error?: string | null;
}

/**
 * 简报结构有效性判定（2026-09-14 新增，修复"英文中间态冒充简报"静默成功盲区）。
 * 简报类任务要求正式 text 具备简报特征: 含简报标记(📰/新闻简报/日报等) + 中文主体占比达标。
 * 纯英文中间态句(如 "Let me pull a few more specific details...") 长度达标但无简报结构 → 判无效。
 */
function isPlausibleBriefing(text: string): boolean {
  if (!text) return false;
  const briefingMarkers = ['📰', '📊', '新闻简报', '每日新闻', '简报', '日报'];
  const hasMarker = briefingMarkers.some((mk) => text.includes(mk));
  if (!hasMarker) return false;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const total = text.replace(/\s/g, '').length || 1;
  // 中文主体占比 > 30% 才算简报（避免纯英文内容冒充）
  return cjk / total > 0.3;
}

/**
 * 扫描 agent run 消息，判定最终输出是否有效。
 * 规则: 最后一条 assistant 消息必须包含 >= minTextLen 字符的正式 text。
 * 加固(2026-09-14):
 *  - 检测 stopReason=error / errorMessage → LLM_ERROR（如 arkcode 429 限流打断最终生成）
 *  - 简报类任务(briefingJobIds)额外做结构校验 → INVALID_BRIEFING
 */
function scanFinalOutput(messages: unknown[], opts?: { isBriefingJob?: boolean }): AssistantScanResult {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: true, reason: undefined };
  }

  const assistants = messages.filter(
    (m: any) => m && m.message && m.message.role === 'assistant' && Array.isArray(m.message.content),
  ) as any[];

  if (assistants.length === 0) {
    return { ok: true, reason: undefined };
  }

  const last = assistants[assistants.length - 1];
  const content: any[] = last.message.content;

  const textPart = content.find((c) => c.type === 'text');
  const thinkingPart = content.find((c) => c.type === 'thinking');
  const hasToolCall = content.some((c) => c.type === 'toolCall');

  const text = textPart && typeof textPart.text === 'string' ? textPart.text : '';
  const thinking = thinkingPart && typeof thinkingPart.thinking === 'string' ? thinkingPart.thinking : null;

  // ★ 加固1: LLM 生成中断/报错（stopReason=error / errorMessage，如 429 限流、超时、敏感拦截）
  const stopReason = last.message.stopReason || last.message.stop_reason;
  const errorMsg = last.message.errorMessage || last.message.error || '';
  if (stopReason === 'error' || errorMsg) {
    return { ok: false, reason: 'LLM_ERROR', thinking, text: text || null, error: errorMsg || null };
  }

  // 有效: 正式 text 长度达标
  if (text.trim().length >= config.minTextLen) {
    // ★ 加固2: 简报类任务结构校验 — 长度达标但非简报结构（英文中间态）→ 判无效
    if (opts?.isBriefingJob && !isPlausibleBriefing(text)) {
      return { ok: false, reason: 'INVALID_BRIEFING', thinking, text: text || null };
    }
    return { ok: true, reason: undefined };
  }

  // 最后一条只有 toolCall（run 中断在工具调用阶段）→ 不算 thinking-only，标记 EMPTY 但不高亮提取
  if (hasToolCall && !text.trim() && !thinking) {
    return { ok: false, reason: 'EMPTY', thinking: null, text: text || null };
  }

  // thinking-only 或 text 过短 / 空
  if (thinking && !text.trim()) {
    return { ok: false, reason: 'THINKING_ONLY', thinking, text: text || null };
  }
  if (!text.trim() && !thinking) {
    return { ok: false, reason: 'EMPTY', thinking: null, text: null };
  }
  // text 过短（可能是中间态）
  return { ok: false, reason: 'TOO_SHORT', thinking, text };
}

/**
 * 从 thinking 中提取简报正文（找 📰 或 # 开头的标题行作为起点）
 */
function extractBriefingFromThinking(thinking: string): string | null {
  if (!thinking) return null;
  // 常见简报标题起点
  const markers = ['📰', '📊', '新闻简报', '简报', '日报'];
  for (const mk of markers) {
    const idx = thinking.indexOf(mk);
    if (idx !== -1) {
      const candidate = thinking.substring(idx).trim();
      if (candidate.length >= config.minTextLen) return candidate;
    }
  }
  // 退而求其次: 取最后 1/3（通常简报在思考末尾）
  const tail = thinking.substring(Math.floor(thinking.length * 2 / 3)).trim();
  return tail.length >= config.minTextLen ? tail : null;
}

// ============================
// agent_end Hook
// ============================

async function agentEndHandler(event: any, ctx: any) {
  try {
    const trigger = ctx && (ctx.trigger || ctx.messageProvider);
    const sessionKey = (ctx && ctx.sessionKey) || '';

    // 仅处理 cron 触发的运行（sessionKey 含 ':cron:' 为兜底判断）
    const isCron = trigger === 'cron' || /:cron:/.test(sessionKey);
    if (!isCron) return;

    const jobMatch = sessionKey.match(/:cron:([^:]+)/);
    const jobId = jobMatch ? jobMatch[1] : 'unknown';

    // 触发埋点（2026-09-14 新增，用于验证守卫对 cron 运行是否真实生效）
    logger.info(`agent_end fired for cron job=${jobId} (guard scanning)`);

    // 简报类任务判定（配置白名单），启用简报结构校验
    const briefingIds = Array.isArray(config.briefingJobIds) ? config.briefingJobIds : [];
    const isBriefingJob = briefingIds.includes(jobId);

    const result = scanFinalOutput(event.messages, { isBriefingJob });
    if (result.ok) {
      // 输出正常，仅记录轻量审计（debug 级，不入审计文件避免噪音）
      return;
    }

    logger.warn(`[cron-guard] ⚠️ cron 任务输出异常 job=${jobId} reason=${result.reason} sessionKey=${sessionKey}${result.error ? ` err=${result.error}` : ''}`);

    // 审计记录
    await appendAudit({
      event: 'cron_output_anomaly',
      jobId,
      sessionKey,
      reason: result.reason,
      error: result.error || event.error || null,
      success: event.success,
      durationMs: event.durationMs || null,
    });

    const reasonText =
      result.reason === 'LLM_ERROR'
        ? `最终生成阶段 LLM 调用报错中断（stopReason=error）${result.error ? `: ${result.error}` : ''}，正式输出缺失`
        : result.reason === 'INVALID_BRIEFING'
          ? `正式输出长度达标但非简报结构（疑似英文中间态/无板块标记），判定无效`
          : result.reason === 'THINKING_ONLY'
            ? '最终简报全部写入了思考(reasoning)内容，正式输出为空'
            : result.reason === 'TOO_SHORT'
              ? `最终输出过短(<${config.minTextLen}字符)，疑似中间态`
              : '最终输出为空（可能运行中断）';

    let body = `⚠️ **cron 任务输出异常告警**\n\n` +
      `- **任务**: \`${jobId}\`\n` +
      `- **会话**: \`${sessionKey}\`\n` +
      `- **原因**: ${reasonText}\n` +
      `- **系统状态**: success=${event.success}${event.error ? `, error=${event.error}` : ''}\n` +
      `- **时间**: ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}\n\n`;

    // autoRescue: thinking-only / LLM_ERROR / INVALID_BRIEFING 场景自动从思考提取补发
    const rescueable = ['THINKING_ONLY', 'LLM_ERROR', 'INVALID_BRIEFING'].includes(result.reason as string);
    let rescued = false;
    if (config.autoRescue && rescueable && result.thinking) {
      const briefing = extractBriefingFromThinking(result.thinking);
      if (briefing) {
        const ok = await sendDingTalkMessage(
          briefing + '\n\n---\n⏰ 本条为 cron-guard 自动补发（原任务输出异常：内容未正式输出/无效）。',
          '📰 cron 任务自动补发',
        );
        if (ok) {
          rescued = true;
          await appendAudit({ event: 'cron_output_rescued', jobId, sessionKey, reason: result.reason });
        }
      }
    }

    if (rescued) {
      body += `✅ **已自动补发**：已从思考内容提取简报并发送至钉钉。`;
    } else {
      body += `⚠️ 请人工检查该任务输出（可查看 cron/runs/${jobId}.jsonl 与对应 session）。`;
    }

    await sendDingTalkMessage(body, '🔔 cron-guard 告警');
  } catch (err) {
    logger.error(`agentEndHandler error: ${(err as Error).message || err}`);
  }
}

// ============================
// 插件注册
// ============================

export default function register(api: any) {
  if (!api || typeof api.on !== 'function') {
    logger.error('Plugin API not available or incompatible');
    return;
  }

  if (api.pluginConfig && typeof api.pluginConfig === 'object') {
    config = { ...DEFAULT_CONFIG, ...api.pluginConfig };
  } else if (api.config) {
    config = { ...DEFAULT_CONFIG, ...api.config };
  }

  if (!config.enabled) {
    logger.info('cron-guard plugin is disabled by config');
    return;
  }

  // v1.0: 幂等重绑（无模块级单例短路，对齐 session-mode-plugin v1.6）
  logger.info('register() called');

  try {
    api.on('agent_end', agentEndHandler);
    logger.info('✅ agent_end hook registered (cron output guard)');
    logger.info(`cron-guard plugin v1.0.0 initialized (minTextLen=${config.minTextLen}, autoRescue=${config.autoRescue}, dingtalkUserId=${config.dingtalkUserId})`);
  } catch (err) {
    logger.error(`Failed to register hooks: ${(err as Error).message || err}`);
  }
}

// 导出核心逻辑（供测试/运维诊断）
export { scanFinalOutput, extractBriefingFromThinking };
