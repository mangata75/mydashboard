/**
 * workbench-bridge-plugin v1.0.0
 *
 * 《WorkBench完整技术方案-应用层架构v2定稿》§6 —— OpenClaw 世界的唯一桥接点。
 *
 * 职责（3 个 hook，全部只消费 / 只追加，不写任何 OpenClaw 状态）：
 *   ① agent_end         —— 任务进度上报（priority 最低，排在 5 个现有扩展之后）
 *   ② before_prompt_build —— 工作空间上下文注入（appendSystemContext 追加，不覆盖）
 *   ③ after_tool_call    —— 写文件类工具产物自动捕获（不拦截、不阻塞）
 *
 * 铁律（§6.1）：
 *   - 只读不写：从不写 mode_state.json / sessions/*.jsonl / L1-L3 任何文件
 *   - 只追加不覆盖：注入一律 appendSystemContext
 *   - 不抢触发权：不注册 before_dispatch / before_tool_call
 *   - 失败静默降级：workbench 挂了 → bridge 变 no-op，OpenClaw 对话完全正常
 *   - 注册规范（2026-09-03 去单例改造结论）：资源单例模块级保存（fetch 全局即可），
 *     hook 每轮完整注册，不做模块级布尔短路 —— 热重载时 register(新api) 必须重新 api.on
 *
 * 灰度开关（openclaw.json plugins.entries["workbench-bridge"].config）：
 *   enabled       总开关，默认 false（安装即生效是事故，不装即灰度）
 *   mode          off | allowlist | all，默认 allowlist
 *   sessionKeys   灰度白名单（allowlist 模式下为空 = 对谁都不生效）
 *
 * 通信：HTTP → workbench 本地 API（/api/bridge/*），超时即放弃，无重试。
 */

// ============================
// 配置
// ============================

interface BridgeConfig {
  enabled: boolean;
  mode: 'off' | 'allowlist' | 'all';
  sessionKeys: string[];
  workbenchUrl: string;
  httpTimeoutMs: number;
  injectionEnabled: boolean;
  captureEnabled: boolean;
  reportEnabled: boolean;
  maxArtifactContentChars: number;
}

const DEFAULT_CONFIG: BridgeConfig = {
  enabled: false,                          // 灰度安全：默认关
  mode: 'allowlist',                       // off | allowlist | all
  sessionKeys: [],                         // 空白名单 = 对谁都不生效
  workbenchUrl: 'http://127.0.0.1:3210',
  httpTimeoutMs: 2000,                     // 快速降级，不拖慢 hook 链
  injectionEnabled: true,
  captureEnabled: true,
  reportEnabled: true,
  maxArtifactContentChars: 100_000,        // 上报 content 截断（防撑爆 HTTP 层）
};

let config: BridgeConfig = { ...DEFAULT_CONFIG };

// 模块级资源单例：无状态，热重载安全（fetch 本身就是全局单例）

// ============================
// 常量
// ============================

// 写文件类工具（产物捕获目标）。只读结果，绝不拦截。
const WRITE_TOOLS: Set<string> = new Set(['write', 'write_file', 'edit', 'patch', 'pdf_write']);

// ============================
// 工具函数
// ============================

function log(level: 'info' | 'warn' | 'debug', msg: string): void {
  const line = `[workbench-bridge] ${msg}`;
  if (level === 'info') console.log(line);
  else if (level === 'warn') console.warn(line);
  else console.debug(line);
}

function mergeConfig(raw: any): BridgeConfig {
  const merged: BridgeConfig = { ...DEFAULT_CONFIG };
  if (!raw || typeof raw !== 'object') return merged;
  for (const key of Object.keys(DEFAULT_CONFIG) as (keyof BridgeConfig)[]) {
    if (raw[key] !== undefined) {
      (merged as any)[key] = raw[key];
    }
  }
  if (merged.mode !== 'off' && merged.mode !== 'allowlist' && merged.mode !== 'all') {
    merged.mode = 'allowlist';
  }
  if (!Array.isArray(merged.sessionKeys)) merged.sessionKeys = [];
  if (typeof merged.workbenchUrl === 'string' && merged.workbenchUrl.endsWith('/')) {
    merged.workbenchUrl = merged.workbenchUrl.slice(0, -1);
  }
  return merged;
}

/** 灰度判定：本会话是否在 bridge 生效范围内 */
function isSessionAllowed(sessionKey: string | null): boolean {
  if (!config.enabled || config.mode === 'off') return false;
  if (!sessionKey) return false;
  if (config.mode === 'all') return true;
  return config.sessionKeys.includes(sessionKey);
}

/**
 * 内部会话全局放行规则（对齐 session-mode-plugin v1.1+）：
 * subagent / cron / memory 提炼 / 临时会话不注入、不上报、不捕获 ——
 * workbench task 是主 agent 视角，subagent 产物由主 agent 汇总。
 */
function isInternalSession(sessionKey: string | null, sessionId: string | null): boolean {
  if (sessionId && sessionId.startsWith('memory-')) return true;
  if (!sessionKey) return false;
  if (sessionKey.includes(':memory-scene-extract-')) return true;
  if (sessionKey.includes(':subagent:')) return true;
  if (sessionKey.startsWith('temp:')) return true;
  if (sessionKey.includes(':cron:')) return true;
  if (sessionKey.includes('memory-l1-extraction-')) return true;
  return false;
}

/** 提取会话标识（对齐 session-mode-plugin 的 extractSessionIds 双来源容错） */
function extractSessionIds(event: any, ctx: any): { sessionKey: string | null; sessionId: string | null } {
  const sessionKey = ctx?.sessionKey || event?.sessionKey || null;
  const sessionId = ctx?.sessionId || event?.sessionId || null;
  return { sessionKey, sessionId };
}

/** HTTP 请求（超时即放弃，返回 null；绝不抛出） */
async function fetchJson(path: string, init?: RequestInit): Promise<any | null> {
  try {
    const url = config.workbenchUrl + path;
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(config.httpTimeoutMs),
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    });
    if (!res.ok) {
      // 4xx/5xx 是业务侧明确拒绝（配额、参数），不重试
      const body = await res.text().catch(() => '');
      log('debug', `HTTP ${res.status} ${path}: ${body.slice(0, 200)}`);
      return null;
    }
    return await res.json();
  } catch {
    // 超时 / 连接失败 / JSON 解析失败 —— workbench 挂了，静默降级
    return null;
  }
}

// ============================
// Hook ①：agent_end —— 任务进度上报
// ============================

async function agentEndHandler(event: any, ctx: any): Promise<void> {
  try {
    if (!config.reportEnabled) return;
    const { sessionKey, sessionId } = extractSessionIds(event, ctx);
    if (isInternalSession(sessionKey, sessionId)) return;
    if (!isSessionAllowed(sessionKey)) return;

    const result = await fetchJson('/api/bridge/report', {
      method: 'POST',
      body: JSON.stringify({
        sessionKey,
        success: event?.success ?? true,
        error: event?.error ?? null,
        durationMs: event?.durationMs ?? null,
      }),
    });
    // workbench 侧 touch 续期在这里发生；失败（null）静默
    if (result?.ok === false) {
      log('debug', `report 降级（${result.reason}），session: ${sessionKey}`);
    }
  } catch (err) {
    log('warn', `agent_end 异常（已降级）: ${String(err)}`);
  }
}

// ============================
// Hook ②：before_prompt_build —— 工作空间上下文注入
// ============================

async function beforePromptBuildHandler(event: any, ctx: any): Promise<any> {
  try {
    if (!config.injectionEnabled) return event;
    const { sessionKey, sessionId } = extractSessionIds(event, ctx);
    if (isInternalSession(sessionKey, sessionId)) return event;
    if (!isSessionAllowed(sessionKey)) return event;

    const injection = await fetchJson(
      `/api/bridge/injection/${encodeURIComponent(String(sessionKey))}`,
    );
    // 注入文本（含 R2 预算裁剪）由 workbench 组装，bridge 只负责追加
    if (injection?.inject === true && typeof injection.text === 'string' && injection.text.length > 0) {
      return {
        ...event,
        appendSystemContext: injection.text,
      };
    }
    return event;
  } catch (err) {
    log('warn', `before_prompt_build 异常（已降级）: ${String(err)}`);
    return event;
  }
}

// ============================
// Hook ③：after_tool_call —— 产物自动捕获
// ============================

async function afterToolCallHandler(event: any, ctx: any): Promise<void> {
  try {
    if (!config.captureEnabled) return;
    const { sessionKey, sessionId } = extractSessionIds(event, ctx);
    if (isInternalSession(sessionKey, sessionId)) return;
    if (!isSessionAllowed(sessionKey)) return;

    const toolName = String(event?.toolName || ctx?.toolName || '');
    if (!WRITE_TOOLS.has(toolName)) return;
    if (event?.error) return;   // 失败的写调用没有产物

    const params = event?.params || {};
    const path = params.path || params.file_path || params.filename || null;

    // content 提取：write 类有全文；edit 类只有 old/new 片段 → 拼成 diff 记录
    let content: string | null = null;
    if (typeof params.content === 'string') {
      content = params.content;
    } else if (toolName === 'edit' && (params.new_string || params.newText || params.replacement)) {
      const oldStr = params.old_string || params.oldText || '';
      const newStr = params.new_string || params.newText || params.replacement;
      content = `--- 旧\n${String(oldStr).slice(0, 2000)}\n+++ 新\n${String(newStr)}`;
    }
    if (!content && !path) return;

    // 截断（防撑爆 workbench 的 HTTP 层；workbench 侧还有 200k 二道闸）
    if (content && content.length > config.maxArtifactContentChars) {
      content = content.slice(0, config.maxArtifactContentChars) + '…（bridge 截断）';
    }

    const artifact = await fetchJson('/api/bridge/artifact', {
      method: 'POST',
      body: JSON.stringify({ sessionKey, toolName, path, content }),
    });
    if (!artifact) {
      // 配额超限 / M2 违规 / workbench 挂 → 记日志不阻塞工具调用本身
      log('debug', `产物上报被拒或降级，tool=${toolName}, path=${path}`);
    }
  } catch (err) {
    log('warn', `after_tool_call 异常（已降级）: ${String(err)}`);
  }
}

// ============================
// 注册入口
// ============================

export default function register(api: any) {
  if (!api || typeof api.on !== 'function') {
    log('warn', 'api.on 不可用，bridge 未注册');
    return;
  }

  // 插件配置来源：api.pluginConfig（openclaw.json plugins.entries."workbench-bridge".config）
  // 注意：api.config 是完整全局配置，不是本插件配置（session-mode 的 memoryScope 教训）
  config = mergeConfig(api.pluginConfig);

  // v1.6 教训：不做模块级单例短路。热重载会以新 api 重新调用 register()，
  // 必须重新 api.on 写入新 registry，内核按 registry 去重。
  api.on('agent_end', agentEndHandler);
  api.on('before_prompt_build', beforePromptBuildHandler);
  api.on('after_tool_call', afterToolCallHandler);

  log('info', `registered（enabled=${config.enabled}, mode=${config.mode}, ` +
    `allowlist=${config.sessionKeys.length}, workbench=${config.workbenchUrl}）`);
}
