/**
 * 任务系统常量定义
 *
 * 对应《WorkBench完整技术方案-应用层架构v2定稿》：
 * - §3.1 tasks 6 态状态机 + VALID_TRANSITIONS 白名单
 * - §4.1 三种切换语义（park / queue / abandon）
 * - §10.1 R2：注入预算限长（bridge prompt 注入 ≤ 预算）
 * - §10.1 R3：session 映射 TTL + 校验 + 错位降级
 */

// ========== 任务状态（6 态） ==========

export const TASK_STATES = [
  'pending',      // 已创建，未开始
  'in_progress',  // 执行中
  'parked',       // 已挂起（保留上下文，可恢复）
  'completed',    // 已完成（终态，只能清理）
  'abandoned',    // 已放弃（≠ deleted 软删，留 30 天审计）
  'deleted',      // 软删除
];

// ========== 状态转换白名单（非法转换直接拒绝，不做隐式漂移） ==========

export const VALID_TRANSITIONS = {
  pending:     ['in_progress', 'deleted'],
  in_progress: ['parked', 'pending', 'completed', 'abandoned', 'deleted'],
  parked:      ['in_progress', 'abandoned', 'deleted'],  // resume 回 in_progress
  completed:   ['deleted'],                              // 终态，只能清
  abandoned:   ['deleted'],                              // 终态，只能清
  deleted:     [],                                       // 不可恢复
};

// ========== 切换语义（§4.1，由用户原话决定，LLM 不代决） ==========

export const SWITCH_ACTIONS = ['park', 'queue', 'abandon'];

export const PARK_REASONS = [
  'user_switch',     // 用户明确"先做别的，待会回来"
  'await_input',     // 等待用户补充信息
  'resource_block',  // 资源阻塞（依赖未就绪等）
  'auto_timeout',    // 系统自动挂起（超时策略）
];

// ========== R2：注入预算（bridge plugin 的 prompt 注入限长） ==========
//
// workbench 注入工作空间上下文时挤占 140k 预算的对策：
// 注入内容按优先级裁剪，总长不超过预算。

export const INJECTION_BUDGET = {
  // 注入总预算（字符数，约 2k tokens）
  maxTotalChars: 6000,
  // 各分段预算
  maxDigestChars: 2500,        // 恢复要点摘要
  maxArtifactsListed: 8,       // 产物清单最多列 N 条（只列标题）
  maxArtifactTitleChars: 80,   // 单条产物标题截断
  maxOpenQuestions: 5,         // 未决问题最多列 N 条
};

// ========== R3：session 映射（workbench ↔ OpenClaw 会话） ==========
//
// 映射存在 workbench 自己的 SQLite（不写 OpenClaw 的 mode_state）。
// 强一致性三件套：
//   1. TTL —— expires_at 到期即视为 stale，查询自动降级为"无活动任务"
//   2. 校验 —— 每次 resolve 都回查 task 是否仍存在/仍非终态
//   3. 降级 —— 任何不一致（过期/任务没了/状态漂移）一律返回 null（不注入），而不是注入错误上下文

export const SESSION_MAP = {
  // 映射有效期（毫秒）。bridge 每次成功上报会 touch 续期。
  ttlMs: 24 * 60 * 60 * 1000,        // 24h
  // 过期清理检查间隔（毫秒，供 TTL cron 用）
  cleanupIntervalMs: 60 * 60 * 1000,  // 1h
  // 允许续期的任务状态（终态任务不续期）
  renewableStatuses: ['in_progress', 'parked'],
};

// ========== 快照 ==========

export const SNAPSHOT_KINDS = ['park', 'manual', 'auto'];

// abandoned 任务保留天数（审计期）
export const ABANDONED_RETENTION_DAYS = 30;

// ========== v2 P1：产物生命周期与治理 ==========
//
// 四生命周期（§5.1）：
//   ephemeral  临时草稿/中间过程 → 会话结束 24h 自动清
//   working    任务执行产物      → 任务 completed/abandoned 后 7 天清
//   deliverable 用户认可交付物   → 不清理，promote 进知识库
//   archival   长期归档          → 默认 1 年

export const ARTIFACT_LIFECYCLES = ['ephemeral', 'working', 'deliverable', 'archival'];

export const ARTIFACT_TTL = {
  ephemeralHours: 24,        // ephemeral 创建后 24h 过期
  workingAfterTerminalDays: 7, // working 在任务终态后 7 天过期
  archivalYears: 1,          // archival 默认保留 1 年
};

// 入口配额（§5.2 第一道闸门）：每会话上限，超额拒绝创建并提示归档
export const ARTIFACT_QUOTAS = {
  ephemeral: 50,
  working: 20,
  deliverable: 100,
  archival: 200,
};

// M2 命名空间：title 前缀白名单（禁止与 OpenClaw L2 场景块命名冲突）
export const ARTIFACT_TITLE_PREFIXES = ['ws:', 'task:'];

// promote 单向门：允许发起 promote 的生命周期
export const PROMOTABLE_LIFECYCLES = ['working', 'deliverable'];

// ========== v2 P1：TTL cron（轻量、可关） ==========
//
// 教训：之前 5 分钟健康检查 cron 太重被删。所以这里：
//   - 默认 1h 间隔
//   - WORKBENCH_TTL_CRON=off 可完全关闭
//   - 单次执行限时（异常不抛出，只记日志）

export const TTL_CRON = {
  defaultIntervalMs: 60 * 60 * 1000,  // 1h
  enabledByDefault: true,
};
