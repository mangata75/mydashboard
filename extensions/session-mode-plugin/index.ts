/**
 * Session Mode Plugin v1.6
 *
 * v1.6 修复 (/mode 失效复发根因: 插件热重载导致 hook 丢失):
 * - 根因: OpenClaw 处理媒体附件(zip/图片等)时会触发插件系统热重载
 *   (loadOpenClawPlugins 重跑, 新建 registry + 新 api), 而本插件用模块级
 *   `hookRegistered` 单例标志在 register() 开头短路, 导致重载时 register(新api)
 *   直接 return, 4 个 hook 未写入新 registry, initializeGlobalHookRunner 用缺
 *   session-mode 的新 registry 重建 hookRunner → before_dispatch 链丢失 → /mode
 *   与 plan 状态机全部失效。
 * - 修复: 删除模块级 hookRegistered 短路, 让 register() 每次幂等重绑 hook
 *   (对齐 context-optimizer 无单例保护模式, 每次 register(新api) 都重新 api.on,
 *   内核按新 registry 去重, 不会叠加 handler)。
 * - 附加: register() 入口增加 "register() called" 日志, 供 mode-hook 健康探针
 *   识别「重载后是否重新注册」。
 *
 * v1.5 合并统一 (确认词强短语 + 提示同源):
 * - 以 v1.4 终态修复为基础, 应用强短语方案: CONFIRM_PHRASES=['确认执行','继续执行']
 * - 移除 CONFIRM/CANCEL 中 'y'/'n'/'ok'/'yes'/'可以'/'好的'/'cancel'/'no' 等子串误判源
 *   (v1.4 曾回退 v1.3 的 cancel-fix, 单字母 n/y 回归)
 * - 拦截提示改为与判定同源: 请回复「确认执行」或「继续执行」解锁
 * - await_conf 与终态恢复统一使用 CONFIRM_PHRASES
 *
 * 会话级模式管理插件
 * - 问答模式 (QA): 直接回答, 仅允许只读工具
 * - 计划模式 (Plan): 先规划再执行, 需要用户确认
 * - 会话级记忆: 每个会话独立的 persona/memory/skills
 *
 * v1.1 修复:
 * - 内部会话全局放行 (memory-tdai/cron/subagent/temp 不受模式约束)
 * - 参考 memory-tdai 的 SessionFilter 白名单规则
 *
 * v1.2 修复 (P0-1: QA 模式只读命令白名单):
 * - exec/terminal/shell/bash 等执行类工具, 若命令匹配只读命令白名单则放行
 * - 白名单命令: curl/wget/ps/cat/ls/grep/head/tail/wc/netstat/ss/df/free/uptime/systemctl status 等
 * - 安全防护: 写操作模式仍拦截 (重定向 >、tee、curl -o/-X POST、rm -rf 等)
 * - 解决 QA 模式下 agent 无法执行 curl 探测端口等问题, 避免绕路多轮
 *
 * v1.3 修复 (plan 模式状态机死锁 + 硬约束加固):
 * - A: before_dispatch 补 completed→planning 回环边 — 终态(completed/rejected/interrupted)
 *      收到新消息即重置为 planning, 恢复状态机闭环 (此前 completed 是单次任务终态,
 *      钉钉会话长期存活导致第二次任务起状态永久冻结)
 * - B: before_tool_call 将 plan 模式非 executing 状态纳入只读约束 — 用户确认前
 *      硬拦截写工具 (此前 plan 模式只靠提示词软约束, 无硬兜底)
 *
 * v1.4 修复 (A 回环边回归: 终态确认短语被吞):
 * - 问题: v1.3 A 回环边「先终态重置、后确认判定」, completed 终态收到「确认执行」
 *        被重置成 planning 吞掉, 确认分支永不命中, 状态卡 planning + B 硬约束锁死写工具
 * - 修复: 重构 before_dispatch 状态机, 终态细分处理 —
 *        终态 + 强确认短语(确认/继续/执行/confirm/continue/proceed) → executing 恢复执行
 *        终态 + 取消短语 → 保持终态 (无害)
 *        终态 + 其他文本 → planning (新一轮任务)
 *        await_conf 确认/取消/修改分支不变, 移到终态判定之后
 *
 * 集成方式:
 * - before_dispatch: 拦截 /mode 命令, 注入模式提示
 * - before_prompt_build: 向系统提示词注入模式指令
 * - before_tool_call: QA模式 / plan非executing 状态下过滤写工具 (只读命令白名单放行)
 * - agent_end: 清理会话资源
 *
 * 状态存储:
 *   /root/.openclaw/sessions/{sessionId}/mode_state.json
 */

import * as fs from 'fs';
import * as path from 'path';

// ============================
// 类型定义
// ============================

type SessionMode = 'qa' | 'plan';
type PlanState = 'planning' | 'await_conf' | 'executing' | 'completed' | 'rejected' | 'interrupted';

interface SessionModeState {
  sessionId: string;
  mode: SessionMode;
  planState: PlanState;
  memoryScope: 'global' | 'session' | 'hybrid';
  role: string;
  createdAt: string;
  updatedAt: string;
}

interface PluginConfig {
  enabled: boolean;
  defaultMode: SessionMode;
  memoryScope: 'global' | 'session' | 'hybrid';
  qaAllowReadonly: boolean;
  planRequireConfirmation: boolean;
}

// ============================
// 常量
// ============================

const OPENCLAW_HOME = process.env.OPENCLAW_HOME || '/root/.openclaw';
const SESSIONS_DIR = path.join(OPENCLAW_HOME, 'sessions');

// QA模式禁止的工具 (写操作 + 执行)
const QA_BLOCKED_TOOLS: Set<string> = new Set([
  // 通用名（兜底）
  'write_file', 'patch', 'terminal', 'process',
  'browser_click', 'browser_type', 'browser_press',
  'execute_code', 'delegate_task', 'cronjob',
  'send_message', 'image_generate', 'skill_manage',
  'text_to_speech', 'ha_call_service',
  // OpenClaw 实际工具名（写/执行/发送/状态变更）
  'edit', 'write', 'exec', 'message', 'browser', 'canvas', 'tts',
  'sessions_send', 'sessions_spawn', 'subagents', 'image_edit',
  'upload', 'pdf_write',
  // 会话/进程管理类
  'session_restart', 'gateway', 'shell', 'bash'
]);

// 执行类工具名: 这些工具实际执行 shell 命令, 需要走只读命令白名单判断
const EXEC_TOOLS: Set<string> = new Set([
  'exec', 'terminal', 'shell', 'bash', 'process', 'run', 'execute', 'cmd',
]);

// 强确认短语（提示与判定同源，整词不误撞）
const CONFIRM_PHRASES = ['确认执行', '继续执行'];
const CANCEL_KEYWORDS = ['取消', '不行', '放弃', 'abort'];
const MODIFY_INDICATORS = ['修改', '调整', '改成', '不要', '换成', 'modify', 'change', 'instead'];

// 模式提示词
const QA_MODE_PROMPT = `## 当前模式: 问答模式 (QA Mode)

你处于问答模式。请直接回答用户问题, 不要执行任何修改操作。

规则:
- 可以使用只读工具 (read_file, web_search, session_search, memory 等) 辅助回答
- 允许使用 exec/terminal 执行只读命令 (curl, ps, cat, ls, grep, head, tail, wc, netstat, ss, df, free, uptime, systemctl status 等)
- 禁止使用写工具 (write_file, patch, terminal 写操作, execute_code 等)
- 禁止执行任何会修改文件、系统状态或发送消息的操作
- 直接给出分析和建议, 不需要制定执行计划
- 如果用户需要你执行操作, 提示用户切换到计划模式 (发送 /mode plan)`;

const PLAN_MODE_PROMPT = `## 当前模式: 计划模式 (Plan Mode)

你处于计划模式。请先分析用户需求, 制定详细的执行计划, 然后等待用户确认。

工作流程:
1. 分析需求: 理解用户意图, 确定要完成什么
2. 制定计划: 按以下格式输出计划
3. 等待确认: 用户确认后才能执行

计划格式:
### 执行计划
**目标**: [简述要完成什么]
**步骤**:
1. [步骤1] — 使用工具: [工具名] — 预期: [结果]
2. [步骤2] — 使用工具: [工具名] — 预期: [结果]
**影响范围**: [会修改哪些文件/系统]
**风险评估**: [潜在问题和回滚方案]

确认机制:
- 用户回复 "确认执行" 或 "继续执行" → 开始执行计划
- 用户回复修改建议 → 更新计划后重新等待确认
- 用户回复 "取消" → 取消计划, 回到待命状态

⚠️ 对 AI 的确认话术硬约束（2026-09-04 加固）:
- 当你需要用户确认/解锁时, 提示语必须写: 请回复「确认执行」或「继续执行」解锁
- 禁止让用户回复编号/变体确认（如"1确认 2OK 3确认""明白""OK""好的""继续实现""跑"）——这些不是解锁短语, 会导致工具锁定
- 确认短语唯一来源 = CONFIRM_PHRASES, 提示与判定必须同源（提示写什么, 代码就认什么）`;

const SWITCH_SUGGEST = `检测到你可能需要执行操作, 但当前处于问答模式 (仅允许只读)。
如果需要执行操作, 请发送 /mode plan 切换到计划模式。`;

/**
 * 只读命令白名单前缀: 命令以此开头 (可带 sudo/env/超时等前缀) 时放行。
 *
 * 注意: 判定采用「首词匹配」而非 substring, 防止 `notcat`/`rmcat` 之类绕过;
 * 且命令整体必须不命中 WRITE_PATTERNS 中的写操作模式。
 */
const READONLY_COMMAND_PREFIXES: string[] = [
  // 网络探测 (只读)
  'curl', 'dig', 'nslookup', 'ping', 'nc -z', 'host', 'getent',
  // 进程/系统状态 (只读)
  'ps', 'top -b', 'vmstat', 'iostat', 'sar', 'dmesg', 'uptime',
  'netstat', 'ss', 'lsof', 'pidstat',
  // 文件查看/检索 (只读)
  'cat', 'ls', 'grep', 'head', 'tail', 'wc', 'stat', 'du', 'find', 'which',
  'whereis', 'type', 'file', 'readlink', 'md5sum', 'sha256sum', 'cksum',
  // 系统信息 (只读)
  'df', 'free', 'uname', 'hostname', 'env', 'printenv', 'date', 'cal',
  'id', 'who', 'whoami', 'last', 'history', 'jobs', 'locale',
  // systemctl 状态查询 (只读子命令)
  'systemctl status', 'systemctl is-active', 'systemctl is-enabled',
  'systemctl list-units', 'systemctl list-timers', 'systemctl list-sockets',
  // service 状态查询
  'service --status-all',
];

/**
 * 写操作模式: 命令命中任一模式即视为写操作, 即使前缀在白名单内也拦截。
 * 用于防止只读命令被拼上写参数/管道绕过 QA 限制。
 *
 * 关键豁免:
 *   - curl -o/--output 到 /dev/null 视为健康检查, 放行 (用户实际场景)
 *   - >/dev/null、2>&1 等 fd 重定向放行; 重定向到真实文件拦截
 */
const WRITE_PATTERNS: RegExp[] = [
  // 重定向到文件 (>, >>), 排除 fd 重定向 (2>&1) 和 /dev/null
  /(?<![0-9])\s*>>?\s*(?!\/dev\/null|&)[^&\s<]/,
  // 数字 fd 重定向到文件 (如 2>err.log), 排除 2>&1 和 2>/dev/null
  /\s*[0-9]>>?\s*(?!&|\/dev\/null)[^&\s<]/,
  // 管道到写/执行命令
  /\|\s*tee\b/,
  /\|\s*cat\s*>>?/,
  /\|\s*sed\s+-i\b/,
  /\|\s*sh\b/,
  /\|\s*bash\b/,
  /\|\s*eval\b/,
  // curl 写文件: -O (含组合短选项如 -sO) → 下载到本地, 拦截
  /\bcurl\b[^;|&]*\s-[A-Za-z]*O\b/,
  // curl -o FILE / --output FILE (非 /dev/null) → 拦截
  /\bcurl\b[^;|&]*\s(-o\s+|--output\s+)(?!\/dev\/null)/,
  // curl 提交数据/上传
  /\bcurl\b[^;|&]*\s(--data(?:-raw|-binary|-urlencode)?\b|-d\s|--upload-file|-F\s|-T\s)/,
  // curl 非 GET 方法
  /\bcurl\b[^;|&]*\s-X\s+(POST|PUT|DELETE|PATCH)\b/,
  // 文件/目录修改
  /\brm\b/, /\bmkdir\b/, /\brmdir\b/, /\btouch\b/, /\bmv\b/, /\bcp\b/,
  /\bln\b/, /\bchmod\b/, /\bchown\b/, /\bchgrp\b/, /\bdd\b/,
  /\bsed\s+-i\b/, /\bawk\s*'[^']*>\s*\S+/,
  /\btruncate\b/, /\bmkswap\b/, /\bmkfs\b/, /\bfdisk\b/, /\bparted\b/,
  // find 危险用法 (删除/执行)
  /\bfind\b[^;|&]*\s(-delete|-exec\b|-ok\b|-execdir\b)/,
  // 时间修改 (date -s)
  /\bdate\s+(-s|--set)\b/,
  // 进程/服务管理
  /\bkill\b/, /\bpkill\b/, /\bkillall\b/, /\bnohup\b/, /\bsetsid\b/,
  /\bsystemctl\s+(start|stop|restart|reload|enable|disable|mask|unmask|kill|reset-failed|daemon-reload)\b/,
  /\bservice\s+\w+\s+(start|stop|restart|reload)\b/,
  /\binit\s+\d\b/, /\bshutdown\b/, /\breboot\b/, /\bhalt\b/, /\bpoweroff\b/,
  // 包管理/安装
  /\bapt(\s|-|\b)/, /\bapt-get\b/, /\byum\b/, /\bdnf\b/, /\bzypper\b/, /\bpacman\b/,
  /\bpip\s+install\b/, /\bnpm\s+install\b/, /\bpnpm\s+(add|install)\b/, /\byarn\s+add\b/,
  /\bgo\s+get\b/, /\bcargo\s+install\b/, /\bbrew\s+install\b/,
  // 计划任务/用户/网络配置
  /\bcrontab\b/, /\bat\s+now\b/,
  /\buseradd\s/, /\buserdel\s/, /\busermod\s/, /\bgroupadd\s/,
  // passwd 命令 (排除 /etc/passwd 等文件路径的误伤)
  /(^|\s)(sudo\s+)?passwd(\s|$)/,
  /\bip\s+(addr\s+add|link\s+set|route\s+add|neigh\s+add)\b/,
  /\bifconfig\s+\S+\s+(up|down|add|del)\b/,
  /\bscp\b/, /\brsync\b/, /\bsftp\b/,
  // 危险组合 (sudo + 写命令)
  /\bsudo\s+(rm|mv|cp|dd|chmod|chown|mkfs|fdisk|shutdown|reboot|kill|userdel|passwd)\b/,
  // 通用写文件命令
  /\b(echo|printf)\s+.*>>?/,
  /\bsqlite3\s+\S+\s+('|")(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER)/i,
];

/**
 * 判断命令是否为只读命令 (命中白名单前缀且不含写操作模式)。
 */
function isReadonlyCommand(command: string): boolean {
  if (!command || typeof command !== 'string') return false;
  const trimmed = command.trim();
  if (!trimmed) return false;

  // 1. 先检查写操作模式 — 命中直接视为写操作, 拦截
  for (const pattern of WRITE_PATTERNS) {
    if (pattern.test(trimmed)) {
      getLogger().debug(`Readonly check REJECTED (write pattern '${pattern}'): ${trimmed.slice(0, 120)}`);
      return false;
    }
  }

  // 2. 剥离常见前缀 (sudo/env 变量/超时/nice/时间字段), 提取核心命令
  let core = trimmed;
  for (let i = 0; i < 6; i++) {
    // sudo / setsid / command / nohup (nohup 已在写模式拦截, 这里兜底)
    core = core.replace(/^\s*(sudo|setsid|command|nohup)\s+/i, '');
    // env VAR=VAL ... 前缀
    core = core.replace(/^\s*env\s+([A-Za-z_][A-Za-z0-9_]*=\S+\s+)+/i, '');
    // timeout 10s 之类前缀
    core = core.replace(/^\s*timeout\s+[0-9]+(\.[0-9]+)?[smh]?\s+/i, '');
    // nice [-n N] / ionice [-c N] 前缀
    core = core.replace(/^\s*nice\s+(-n\s+\d+\s+)?/i, '');
    core = core.replace(/^\s*ionice\s+(-c\s+\d+\s+)?/i, '');
    // crontab 时间字段前缀 (5 段: 分 时 日 月 周)
    core = core.replace(/^\s*[0-9*\/,-]+\s+[0-9*\/,-]+\s+[0-9*\/,-]+\s+[0-9*\/,-]+\s+[0-9*\/,-]+\s+/, '');
  }

  if (!core) return false;

  // 3. 匹配白名单前缀 (首词精确匹配, 防止 catfile 之类绕过)
  for (const prefix of READONLY_COMMAND_PREFIXES) {
    if (core === prefix || core.startsWith(prefix + ' ') || core.startsWith(prefix + '\t')) {
      getLogger().debug(`Readonly command allowed: ${trimmed.slice(0, 120)}`);
      return true;
    }
  }

  return false;
}

/**
 * 从 before_tool_call 事件参数中提取命令字符串。
 * 兼容不同框架的参数结构: args/arguments/params/input/parameters,
 * 字段名: command/cmd/cmdline/shell_command/script/code/exec 等。
 */
/**
 * 提取写工具的目标路径（write/edit 的 path 参数）
 */
function extractTargetPath(event: any): string | null {
  const args = event?.args || event?.arguments || event?.params || event?.input || event?.parameters || event?.arg;
  if (!args || typeof args !== 'object') return null;
  const p = args.path ?? args.file_path ?? args.filePath ?? args.file ?? args.filename ?? args.destination ?? args.target;
  return typeof p === 'string' && p.trim() ? p.trim() : null;
}

/**
 * 判断是否"记忆写入"目标（L0 自动捕获放行，2026-09-04）
 * 放行范围: workspace/memory/（日记忆文件/工作日志）+ memory-tdai/（L0/L1 数据）+ WORKLOG.md
 */
function isMemoryWriteTarget(p: string): boolean {
  if (!p) return false;
  const normalized = p.replace(/\\/g, '/');
  if (normalized.includes('/workspace/memory/')) return true;
  if (normalized.includes('/memory-tdai/')) return true;
  if (normalized.startsWith('memory/')) return true;
  if (normalized.startsWith('/root/.openclaw/workspace/memory')) return true;
  if (normalized.endsWith('/WORKLOG.md') || normalized.endsWith('WORKLOG.md')) return true;
  return false;
}

function extractCommandFromArgs(event: any): string | null {
  if (!event) return null;

  const args = event.args || event.arguments || event.params || event.input || event.parameters || event.arg;
  if (!args) return null;

  // 对象形式
  if (typeof args === 'object') {
    const cmd = args.command ?? args.cmd ?? args.cmdline ?? args.shell_command
      ?? args.script ?? args.code ?? args.exec ?? args.cmd_string
      ?? args.line ?? args.text ?? args.value ?? args.commands;
    if (typeof cmd === 'string' && cmd.trim()) return cmd.trim();
    if (Array.isArray(cmd)) {
      const joined = cmd.join(' ');
      if (joined.trim()) return joined.trim();
    }
  }

  // 字符串形式 (整个参数就是命令)
  if (typeof args === 'string' && args.trim()) return args.trim();

  // 兜底: 从事件原始文本提取
  const raw = event.rawArgs || event.raw_arguments || event.inputText;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();

  return null;
}

// ============================
// 配置
// ============================

const DEFAULT_CONFIG: PluginConfig = {
  enabled: true,
  defaultMode: 'qa',
  memoryScope: 'hybrid',
  qaAllowReadonly: true,
  planRequireConfirmation: true,
};

let config: PluginConfig = DEFAULT_CONFIG;

// 会话状态缓存
const sessionStates = new Map<string, SessionModeState>();

// 本轮是否真实执行过任务动作（2026-09-14 修复"确认执行被吞"）
// agent_end 据此决定是否把 executing→completed：
//   - 系统注入轮 / 仅记忆写入轮（L0自动捕获/日志落盘）不视为任务执行 → 保留 executing（确认跨轮生效）
//   - 只有本轮真实放过非簿记工具才判定完成
const turnExecutedFlags = new Map<string, boolean>();

// ============================
// 工具函数
// ============================

function getLogger() {
  return {
    info: (msg: string) => console.log(`[session-mode] ${msg}`),
    error: (msg: string) => console.error(`[session-mode] ERROR: ${msg}`),
    debug: (msg: string) => console.log(`[session-mode] DEBUG: ${msg}`),
  };
}

function getSessionDir(sessionKey: string): string {
  return path.join(SESSIONS_DIR, sessionKey);
}

function getStatePath(sessionKey: string): string {
  return path.join(getSessionDir(sessionKey), 'mode_state.json');
}

/**
 * 解析会话稳定标识（优先 sessionKey，它跨会话稳定；sessionId 会刷新，仅作兜底）。
 */
function extractSessionKey(event: any, ctx: any): string | null {
  const sk = event?.sessionKey || event?.session_key || ctx?.sessionKey || ctx?.session_key;
  if (sk) return sk;
  return ctx?.sessionId || ctx?.session_id ||
    (ctx?.source && (ctx.source.sessionId || ctx.source.session_id)) ||
    (ctx?.agent && ctx.agent.sessionId) ||
    event?.sessionId || event?.session_id ||
    null;
}

/**
 * 同时提取 sessionKey 和 sessionId, 用于内部会话判断
 */
function extractSessionIds(event: any, ctx: any): { sessionKey: string | null; sessionId: string | null } {
  const sessionKey = extractSessionKey(event, ctx);
  const sessionId = ctx?.sessionId || ctx?.session_id ||
    (ctx?.source && (ctx.source.sessionId || ctx.source.session_id)) ||
    (ctx?.agent && ctx.agent.sessionId) ||
    event?.sessionId || event?.session_id ||
    null;
  return { sessionKey, sessionId };
}

// ============================
// 内部会话白名单 (全局放行)
// ============================

/**
 * 判断是否为内部/系统会话, 这类会话不受模式管理约束。
 *
 * 参考来源: memory-tdai 的 SessionFilter (session-filter.ts)
 * 匹配规则:
 *   - sessionId 以 "memory-" 开头 (memory-l1-extraction-session-*, memory-scene-extract-* 等)
 *   - sessionKey 包含 ":memory-scene-extract-"
 *   - sessionKey 包含 ":subagent:"
 *   - sessionKey 以 "temp:" 开头
 *   - sessionKey 包含 ":cron:" (定时任务会话)
 *   - sessionKey 包含 "memory-l1-extraction-"
 */
function isInternalSession(sessionKey: string | null, sessionId: string | null): boolean {
  // sessionId 维度 (memory-tdai 创建的临时会话 ID 以 memory- 开头)
  if (sessionId && sessionId.startsWith('memory-')) {
    return true;
  }

  if (!sessionKey) {
    return false;
  }

  // sessionKey 维度
  if (sessionKey.includes(':memory-scene-extract-')) return true;
  if (sessionKey.includes(':subagent:')) return true;
  if (sessionKey.startsWith('temp:')) return true;
  if (sessionKey.includes(':cron:')) return true;
  if (sessionKey.includes('memory-l1-extraction-')) return true;

  return false;
}

// ============================
// 状态管理
// ============================

function loadSessionState(sessionId: string): SessionModeState | null {
  if (sessionStates.has(sessionId)) {
    return sessionStates.get(sessionId)!;
  }

  try {
    const statePath = getStatePath(sessionId);
    if (fs.existsSync(statePath)) {
      const data = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
      sessionStates.set(sessionId, data);
      return data;
    }
  } catch (err) {
    getLogger().debug(`Failed to load state for ${sessionId}: ${err}`);
  }

  const now = new Date().toISOString();
  const newState: SessionModeState = {
    sessionId,
    mode: config.defaultMode,
    planState: 'planning',
    memoryScope: config.memoryScope,
    role: '',
    createdAt: now,
    updatedAt: now,
  };

  saveSessionState(newState);
  sessionStates.set(sessionId, newState);
  return newState;
}

function saveSessionState(state: SessionModeState): void {
  try {
    const dir = getSessionDir(state.sessionId);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    state.updatedAt = new Date().toISOString();
    fs.writeFileSync(getStatePath(state.sessionId), JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    getLogger().error(`Failed to save state for ${state.sessionId}: ${err}`);
  }
}

function getModePrompt(mode: SessionMode): string {
  if (mode === 'qa') return QA_MODE_PROMPT;
  if (mode === 'plan') return PLAN_MODE_PROMPT;
  return '';
}

function parseUserFeedback(message: string): 'confirmed' | 'cancelled' | 'modified' | 'unknown' {
  const lower = message.trim().toLowerCase();
  for (const kw of CANCEL_KEYWORDS) {
    if (lower.includes(kw)) return 'cancelled';
  }
  // 强短语判定：只认拦截提示里明确告知的确认短语，避免 '可以'/'ok'/'yes'/'y'/'n' 等子串误判
  for (const phrase of CONFIRM_PHRASES) {
    if (lower.includes(phrase)) return 'confirmed';
  }
  for (const kw of MODIFY_INDICATORS) {
    if (lower.includes(kw)) return 'modified';
  }
  return 'unknown';
}

/**
 * 强确认判定: 终态下用于恢复执行, 比 parseUserFeedback 的 confirmed 更严格。
 * 要求消息含明确的"确认继续/执行"动词, 避免 "好的/ok/可以" 弱词在终态下误放行写工具。
 */
function isStrongConfirm(message: string): boolean {
  const lower = message.trim().toLowerCase();
  // 终态恢复执行也用强短语，与 await_conf 判定同源
  return CONFIRM_PHRASES.some(phrase => lower.includes(phrase));
}

function shouldSuggestPlanMode(message: string): boolean {
  const lower = message.toLowerCase();
  const keywords = [
    '修改', '删除', '创建', '执行', '安装', '部署', '更新', '写入',
    'fix', 'create', 'delete', 'modify', 'execute', 'install', 'deploy',
    'update', 'write', 'refactor', 'migrate',
  ];
  return keywords.some(kw => lower.includes(kw));
}

// ============================
// Hook 处理函数
// ============================

/**
 * before_dispatch: 拦截 /mode 命令
 */
async function beforeDispatchHandler(event: any, ctx: any): Promise<any> {
  if (!config.enabled) return event;

  const { sessionKey, sessionId } = extractSessionIds(event, ctx);

  // ★ 内部会话全局放行 — 不拦截、不注入
  if (isInternalSession(sessionKey, sessionId)) {
    return event;
  }

  if (!sessionKey) return event;

  const userMessage = event?.content || event?.userMessage || event?.message || event?.text || '';
  if (typeof userMessage !== 'string') return event;

  const msg = userMessage.trim().toLowerCase();

  const state = loadSessionState(sessionKey);
  if (!state) return event;

  // ★ 每轮开始重置"本轮执行"标记（新消息 = 新轮次）
  turnExecutedFlags.set(sessionKey, false);

  // 处理 /mode 命令
  if (msg === '/mode qa' || msg === '/mode q' || msg === '/mode plan' || msg === '/mode p' || msg === '/mode status') {
    getLogger().info(`Mode command: ${msg} (session: ${sessionKey})`);

    if (msg === '/mode status') {
      return {
        ...event,
        intercepted: true,
        response: `当前模式: ${state.mode}\n计划状态: ${state.planState}\n记忆作用域: ${state.memoryScope}`,
      };
    }

    const newMode: SessionMode = (msg === '/mode plan' || msg === '/mode p') ? 'plan' : 'qa';
    const oldMode = state.mode;
    state.mode = newMode;
    state.planState = newMode === 'plan' ? 'planning' : 'completed';
    saveSessionState(state);

    getLogger().info(`Mode switched: ${oldMode} → ${newMode}`);

    const response = newMode === 'qa'
      ? `已切换到问答模式 (从 ${oldMode})。我将直接回答问题, 不会执行修改操作。`
      : `已切换到计划模式 (从 ${oldMode})。我将先制定计划, 确认后再执行。`;

    return {
      ...event,
      intercepted: true,
      response,
    };
  }

  // ============================================================
  // 计划模式状态机 (v1.4 重构)
  // ============================================================
  // 修复 v1.3 A 回环边的回归: 原「先终态重置、后确认判定」导致 completed 终态
  // 收到「确认执行」被重置成 planning 吞掉, 确认分支永不命中, 状态卡 planning +
  // B 硬约束锁死写工具。
  //
  // 新设计: 终态细分处理, 「确认继续」在终态下永远有效:
  //   终态 + 强确认短语 → executing (恢复被终态吞掉的执行, 放行写工具)
  //   终态 + 取消短语   → 保持终态 (无害)
  //   终态 + 其他文本   → planning (新一轮任务)
  //   await_conf + 确认  → executing (原有闭环)
  //   await_conf + 取消  → rejected + 切回 qa
  //   await_conf + 修改  → planning (重新规划)
  if (state.mode === 'plan') {
    const isTerminal = state.planState === 'completed'
      || state.planState === 'rejected'
      || state.planState === 'interrupted';
    const feedback = parseUserFeedback(userMessage);

    // —— 终态处理 (completed/rejected/interrupted) ——
    if (isTerminal) {
      const prev = state.planState;

      // 强确认短语 → 恢复执行 (修复: 确认继续在终态下永久有效)
      if (isStrongConfirm(userMessage)) {
        state.planState = 'executing';
        saveSessionState(state);
        getLogger().info(`Terminal ${prev} + strong-confirm → executing (session: ${sessionKey})`);
        return event;
      }

      // 取消短语 → 保持终态 (无害, 不重置)
      if (feedback === 'cancelled') {
        getLogger().info(`Terminal ${prev} + cancel → keep ${prev} (session: ${sessionKey})`);
        return event;
      }

      // 其他文本 → 新一轮任务, 重置 planning
      state.planState = 'planning';
      saveSessionState(state);
      getLogger().info(`Terminal ${prev} + new task → planning (session: ${sessionKey})`);
      return event;
    }

    // —— 非终态: await_conf 确认/取消/修改 ——
    if (state.planState === 'await_conf') {
      if (feedback === 'confirmed') {
        state.planState = 'executing';
        saveSessionState(state);
        getLogger().info(`Plan confirmed for session ${sessionKey}`);
      } else if (feedback === 'cancelled') {
        state.planState = 'rejected';
        state.mode = 'qa';
        saveSessionState(state);
        getLogger().info(`Plan cancelled for session ${sessionKey}`);
        return {
          ...event,
          intercepted: true,
          response: '计划已取消。已切换回问答模式。',
        };
      } else if (feedback === 'modified') {
        state.planState = 'planning';
        saveSessionState(state);
        getLogger().info(`Plan being modified for session ${sessionKey}`);
      }
    }
  }

  // QA模式: 检测是否需要建议切换
  if (state.mode === 'qa' && shouldSuggestPlanMode(userMessage)) {
    getLogger().info(`Suggesting plan mode for session ${sessionKey}`);
  }

  return event;
}

/**
 * before_prompt_build: 注入模式提示词
 */
async function beforePromptBuildHandler(event: any, ctx: any): Promise<any> {
  if (!config.enabled) return event;

  const { sessionKey, sessionId } = extractSessionIds(event, ctx);

  // ★ 内部会话全局放行 — 不注入模式提示词
  if (isInternalSession(sessionKey, sessionId)) {
    return event;
  }

  if (!sessionKey) return event;

  const state = loadSessionState(sessionKey);
  if (!state) return event;

  const modePrompt = getModePrompt(state.mode);
  if (!modePrompt) return event;

  if (event) {
    if (event.systemPrompt) {
      event.systemPrompt = modePrompt + '\n\n' + event.systemPrompt;
    } else if (event.system_message) {
      event.system_message = modePrompt + '\n\n' + event.system_message;
    } else {
      event.systemPrompt = modePrompt;
    }
  }

  getLogger().debug(`Injected ${state.mode} mode prompt for session ${sessionKey}`);
  return event;
}

/**
 * before_tool_call: QA模式下过滤写工具
 *
 * v1.2: 执行类工具 (exec/terminal/shell/bash 等) 增加只读命令白名单 —
 *       命令匹配只读白名单 (curl/ps/cat/ls/grep/... 且无写操作模式) 时放行。
 */
async function beforeToolCallHandler(event: any, ctx: any): Promise<any> {
  if (!config.enabled) return event;

  const { sessionKey, sessionId } = extractSessionIds(event, ctx);

  // ★ 内部会话全局放行 — 不过滤工具
  if (isInternalSession(sessionKey, sessionId)) {
    return event;
  }

  if (!sessionKey) return event;

  const state = loadSessionState(sessionKey);
  if (!state) return event;

  // ★ 只读约束判定:
  //   - QA 模式: 永远只读
  //   - Plan 模式: 未进入 executing (用户尚未确认) 时只读; executing 后放行一切
  // (修复: plan 模式此前只靠提示词软约束, 写工具无硬兜底, 未经确认也可能被执行)
  const restrictToReadonly =
    state.mode === 'qa' ||
    (state.mode === 'plan' && state.planState !== 'executing');

  // ★ 执行态（已确认解锁）: 放行所有工具；记录本轮真实动作。
  //   记忆写入（L0自动捕获/日志落盘）视为簿记，不计入"任务执行"，避免系统注入轮误完成。
  if (!restrictToReadonly) {
    const tName = event?.toolName || event?.tool_name || event?.name || '';
    const isMemWrite = (tName === 'write' || tName === 'edit') && isMemoryWriteTarget(extractTargetPath(event) || '');
    if (!isMemWrite) {
      turnExecutedFlags.set(sessionKey, true);
    }
    return event;
  }

  const toolName = event?.toolName || event?.tool_name || event?.name || '';
  if (typeof toolName !== 'string') return event;

  // ★ L0 自动捕获放行（2026-09-04）: 写记忆文件（workspace/memory/ 日记忆 + memory-tdai 数据 + WORKLOG）不被 mode 拦截
  if ((toolName === 'write' || toolName === 'edit') && isMemoryWriteTarget(extractTargetPath(event) || '')) {
    getLogger().info(`Memory write allowed in ${state.mode} mode (session: ${sessionKey})`);
    return event;
  }

  // 不在禁用列表 → 直接放行
  if (!QA_BLOCKED_TOOLS.has(toolName)) {
    return event;
  }

  // ★ P0-1: 执行类工具走只读命令白名单 — 命中则放行
  if (EXEC_TOOLS.has(toolName)) {
    const command = extractCommandFromArgs(event);
    if (command && isReadonlyCommand(command)) {
      getLogger().info(`Readonly cmd allowed in ${state.mode} mode: '${command.slice(0, 120)}' (session: ${sessionKey})`);
      return event;
    }
  }

  const blockReason = state.mode === 'qa'
    ? `当前处于问答模式, 工具 '${toolName}' 被禁用。请发送 /mode plan 切换到计划模式。`
    : `当前处于计划模式, 工具 '${toolName}' 需你确认后才能执行。请回复「${CONFIRM_PHRASES.join('」或「')}」解锁。`;

  getLogger().info(`Blocked tool '${toolName}' in ${state.mode} mode (session: ${sessionKey})`);
  return {
    block: true,
    blockReason,
  };
}

/**
 * agent_end: 清理会话资源
 */
async function agentEndHandler(event: any, ctx: any): Promise<void> {
  const { sessionKey, sessionId } = extractSessionIds(event, ctx);

  // ★ 内部会话全局放行 — 不推进状态机
  if (isInternalSession(sessionKey, sessionId)) {
    return;
  }

  if (!sessionKey) return;

  try {
    const state = loadSessionState(sessionKey);
    if (state && state.mode === 'plan') {
      let changed = false;
      if (state.planState === 'planning') {
        state.planState = 'await_conf';
        changed = true;
      } else if (state.planState === 'executing') {
        // ★ 修复"确认执行被吞": 仅当本轮真实执行过任务动作才判定完成；
        //   否则保留 executing（确认跨轮生效），不再被系统注入轮/仅簿记轮塌回终态
        if (turnExecutedFlags.get(sessionKey) === true) {
          state.planState = 'completed';
          changed = true;
          turnExecutedFlags.delete(sessionKey);
        } else {
          getLogger().info(`executing preserved (no task action this turn): ${sessionKey}`);
        }
      }
      if (changed) {
        saveSessionState(state);
        getLogger().info(`Plan state advanced: ${state.mode}/${state.planState} (session: ${sessionKey})`);
      }
    }
  } catch (err) {
    getLogger().debug(`agent_end state advance failed for ${sessionKey}: ${err}`);
  }

  getLogger().debug(`Agent ended for session ${sessionKey}`);
}

// ============================
// 插件注册
// ============================

export default function register(api: any) {
  const logger = getLogger();

  if (!api || typeof api.on !== 'function') {
    logger.error('Plugin API not available or incompatible');
    return;
  }

  if (api.pluginConfig && typeof api.pluginConfig === 'object') {
    config = {
      ...DEFAULT_CONFIG,
      ...api.pluginConfig,
    };
  } else if (api.config) {
    config = {
      ...DEFAULT_CONFIG,
      ...api.config,
    };
  }

  if (!config.enabled) {
    logger.info('Session mode plugin is disabled by config');
    return;
  }

  // v1.6: 不再用模块级单例短路。插件热重载时会以新 api 重新调用 register(),
  // 必须重新 api.on 把 hook 写入新 registry, 否则 before_dispatch 链丢失 → /mode 失效。
  logger.info('register() called');

  try {
    if (!fs.existsSync(SESSIONS_DIR)) {
      fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    }
  } catch (err) {
    logger.error(`Failed to create sessions dir: ${err}`);
  }

  try {
    api.on('before_dispatch', beforeDispatchHandler);
    logger.info('✅ before_dispatch hook registered');

    api.on('before_prompt_build', beforePromptBuildHandler);
    logger.info('✅ before_prompt_build hook registered');

    api.on('before_tool_call', beforeToolCallHandler);
    logger.info('✅ before_tool_call hook registered');

    api.on('agent_end', agentEndHandler);
    logger.info('✅ agent_end hook registered');

    logger.info(`Session mode plugin v1.6 initialized (defaultMode=${config.defaultMode}, memoryScope=${config.memoryScope})`);
    logger.info('Internal session bypass: memory-*/cron/subagent/temp (global passthrough)');
    logger.info(`Readonly whitelist active: ${READONLY_COMMAND_PREFIXES.length} commands, ${WRITE_PATTERNS.length} write-pattern guards`);
  } catch (err) {
    logger.error(`Failed to register hooks: ${err}`);
  }
}
