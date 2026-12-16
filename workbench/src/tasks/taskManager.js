/**
 * 任务管理器 (Task Manager)
 *
 * 负责任务的完整生命周期管理：
 * - 创建任务 (TaskCreate)
 * - 更新任务 (TaskUpdate)
 * - 查询任务 (TaskGet / TaskList)
 * - 删除任务 (TaskDelete)
 * - 依赖关系管理 (addDependency / removeDependency)
 * - 状态流转 (pending → in_progress → completed / deleted)
 *
 * 对应 WorkBuddy 的 TaskCreate/TaskUpdate/TaskGet/TaskList 工具
 */

import { getDB } from '../db/connection.js';
import { randomUUID } from 'crypto';
import {
  TASK_STATES, VALID_TRANSITIONS, PARK_REASONS, SNAPSHOT_KINDS,
  SESSION_MAP, INJECTION_BUDGET,
} from './constants.js';
import { recordAudit } from '../audit/auditLog.js';

// ========== 任务 CRUD ==========

/**
 * 创建任务
 * @param {object} params
 * @param {string} params.subject - 任务标题（祈使句）
 * @param {string} params.description - 详细描述
 * @param {string} params.activeForm - 进行中显示的现在进行时
 * @param {string} params.owner - 任务负责人
 * @param {number} params.priority - 优先级
 * @param {object} params.metadata - 额外元数据
 * @returns {object} 创建的任务
 */
export function createTask(params) {
  const db = getDB();
  const {
    subject,
    description = '',
    activeForm = '',
    owner = null,
    priority = 0,
    metadata = {},
    sessionKey = null,      // v2: 关联 OpenClaw 会话（workbench 侧映射）
    lifecycle = 'working',  // v2: working | deliverable | ephemeral
  } = params;

  if (!subject || subject.trim().length === 0) {
    throw new Error('任务标题不能为空');
  }

  const id = randomUUID();
  db.prepare(`
    INSERT INTO tasks (id, subject, description, active_form, owner, priority, metadata, session_key, lifecycle)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, subject.trim(), description, activeForm, owner, priority, JSON.stringify(metadata), sessionKey, lifecycle);

  return getTaskById(id);
}

/**
 * 根据 ID 获取任务
 */
export function getTaskById(id) {
  const db = getDB();
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND status != ?').get(id, 'deleted');
  if (!task) return null;

  return _formatTask(task);
}

/**
 * 获取任务列表
 * @param {object} options
 * @param {string} options.status - 状态过滤
 * @param {string} options.owner - 负责人过滤
 * @param {number} options.limit - 返回数量
 * @param {string} options.orderBy - 排序字段
 */
export function listTasks(options = {}) {
  const db = getDB();
  const {
    status = null,
    owner = null,
    limit = 100,
    orderBy = 'created_at',
  } = options;

  let sql = `SELECT * FROM tasks WHERE status != 'deleted'`;
  const params = [];

  if (status) {
    sql += ` AND status = ?`;
    params.push(status);
  }
  if (owner) {
    sql += ` AND owner = ?`;
    params.push(owner);
  }

  // 安全的排序字段
  const validOrderBy = ['created_at', 'updated_at', 'priority', 'subject'];
  const sortField = validOrderBy.includes(orderBy) ? orderBy : 'created_at';
  sql += ` ORDER BY ${sortField === 'priority' ? 'priority DESC, created_at ASC' : sortField + ' DESC'}`;

  if (limit) {
    sql += ` LIMIT ?`;
    params.push(limit);
  }

  const tasks = db.prepare(sql).all(...params);
  return tasks.map(_formatTask);
}

/**
 * 更新任务
 * @param {string} id - 任务ID
 * @param {object} updates - 更新字段
 */
export function updateTask(id, updates) {
  const db = getDB();
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!task) throw new Error(`任务 ${id} 不存在`);

  const fields = [];
  const params = [];

  const allowedFields = ['subject', 'description', 'active_form', 'owner', 'priority', 'metadata'];
  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      fields.push(`${field === 'active_form' ? 'active_form' : field} = ?`);
      if (field === 'metadata') {
        params.push(JSON.stringify({ ...JSON.parse(task.metadata || '{}'), ...updates[field] }));
      } else {
        params.push(updates[field]);
      }
    }
  }

  // 状态变更（v2：白名单转换守卫，非法转换直接抛错，不做隐式漂移）
  if (updates.status) {
    if (!TASK_STATES.includes(updates.status)) {
      throw new Error(`无效状态: ${updates.status}`);
    }
    _assertTransition(task.status, updates.status);
    fields.push('status = ?');
    params.push(updates.status);

    if (updates.status === 'completed') {
      fields.push("completed_at = datetime('now')");
    }
    if (updates.status === 'parked') {
      fields.push("parked_at = datetime('now')");
    }
  }

  if (fields.length === 0) {
    return getTaskById(id); // 无更新
  }

  fields.push("updated_at = datetime('now')");
  params.push(id);

  db.prepare(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`).run(...params);

  return getTaskById(id);
}

/**
 * 删除任务（软删除）
 */
export function deleteTask(id) {
  return updateTask(id, { status: 'deleted' });
}

// ========== 依赖关系管理 ==========

/**
 * 添加依赖关系：taskId 被 blockedByTaskId 阻塞
 * 即 blockedByTaskId 必须先完成，taskId 才能开始
 */
export function addDependency(taskId, blockedByTaskId) {
  const db = getDB();
  if (taskId === blockedByTaskId) {
    throw new Error('任务不能依赖自身');
  }
  // 检查是否存在循环依赖
  if (_hasCircularDependency(blockedByTaskId, taskId)) {
    throw new Error('检测到循环依赖，无法添加');
  }
  db.prepare(`
    INSERT OR IGNORE INTO task_dependencies (task_id, blocked_by_task_id)
    VALUES (?, ?)
  `).run(taskId, blockedByTaskId);
  return getTaskById(taskId);
}

/**
 * 移除依赖关系
 */
export function removeDependency(taskId, blockedByTaskId) {
  const db = getDB();
  db.prepare(`
    DELETE FROM task_dependencies WHERE task_id = ? AND blocked_by_task_id = ?
  `).run(taskId, blockedByTaskId);
  return getTaskById(taskId);
}

/**
 * 检查循环依赖（深度优先搜索）
 */
function _hasCircularDependency(startId, targetId, visited = new Set()) {
  if (startId === targetId) return true;
  if (visited.has(startId)) return false;
  visited.add(startId);

  const db = getDB();
  const deps = db.prepare(`
    SELECT task_id FROM task_dependencies WHERE blocked_by_task_id = ?
  `).all(startId);

  for (const dep of deps) {
    if (_hasCircularDependency(dep.task_id, targetId, visited)) {
      return true;
    }
  }
  return false;
}

// ========== 辅助函数 ==========

/**
 * 格式化任务对象（解析 JSON 字段，添加依赖信息）
 */
function _formatTask(task) {
  const db = getDB();

  // 获取阻塞此任务的依赖
  const blockedBy = db.prepare(`
    SELECT t.id, t.subject, t.status
    FROM task_dependencies td
    JOIN tasks t ON td.blocked_by_task_id = t.id
    WHERE td.task_id = ? AND t.status != 'deleted'
  `).all(task.id);

  // 获取此任务阻塞的后续任务
  const blocks = db.prepare(`
    SELECT t.id, t.subject, t.status
    FROM task_dependencies td
    JOIN tasks t ON td.task_id = t.id
    WHERE td.blocked_by_task_id = ? AND t.status != 'deleted'
  `).all(task.id);

  return {
    id: task.id,
    subject: task.subject,
    description: task.description,
    activeForm: task.active_form,
    status: task.status,
    owner: task.owner,
    priority: task.priority,
    metadata: task.metadata ? JSON.parse(task.metadata) : {},
    sessionKey: task.session_key,
    lifecycle: task.lifecycle,
    parkedAt: task.parked_at,
    parkReason: task.park_reason,
    contextSnapshotId: task.context_snapshot_id,
    blockedBy: blockedBy.map(b => ({ id: b.id, subject: b.subject, status: b.status })),
    blocks: blocks.map(b => ({ id: b.id, subject: b.subject, status: b.status })),
    isBlocked: blockedBy.some(b => b.status !== 'completed'),
    createdAt: task.created_at,
    updatedAt: task.updated_at,
    completedAt: task.completed_at,
  };
}

// ========== 状态流转辅助 ==========

/**
 * 校验状态转换是否合法（白名单守卫）
 */
function _assertTransition(fromStatus, toStatus) {
  const allowed = VALID_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    throw new Error(`非法状态转换: ${fromStatus} → ${toStatus}（允许: ${allowed.join(', ') || '无'}）`);
  }
}

/**
 * 将任务标记为进行中
 */
export function startTask(id) {
  return updateTask(id, { status: 'in_progress' });
}

/**
 * 将任务标记为已完成
 */
export function completeTask(id) {
  return updateTask(id, { status: 'completed' });
}

// ========== v2：挂起 / 恢复 / 放弃 / 重新排队 ==========

/**
 * 挂起任务（park）：保留全部上下文，落快照，之后可恢复
 * @param {string} id - 任务ID
 * @param {object} opts
 * @param {string} opts.reason - 挂起原因（PARK_REASONS 之一，默认 user_switch）
 * @param {string[]} opts.openQuestions - 未决问题清单
 * @param {object} opts.openclawState - OpenClaw 只读快照 {mode, planState}
 * @param {string} opts.digest - 外部提供的摘要（如 LLM 提炼）；缺省用规则生成
 */
export function parkTask(id, opts = {}) {
  const db = getDB();
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!task) throw new Error(`任务 ${id} 不存在`);

  const { reason = 'user_switch', openQuestions = [], openclawState = null, digest = null } = opts;
  if (!PARK_REASONS.includes(reason)) {
    throw new Error(`无效挂起原因: ${reason}（允许: ${PARK_REASONS.join(', ')}）`);
  }

  _assertTransition(task.status, 'parked');

  const snapshot = createTaskSnapshot(id, 'park', {
    digest,
    openQuestions,
    openclawState,
  });

  db.prepare(`
    UPDATE tasks SET status = 'parked', park_reason = ?, context_snapshot_id = ?,
      parked_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
  `).run(reason, snapshot.id, id);

  recordAudit({
    action: 'task.park',
    actor: opts.actor || 'user',
    objectType: 'task',
    objectId: id,
    summary: `挂起任务「${task.subject}」（原因: ${reason}，快照: ${snapshot.id}）`,
    detail: { from: task.status, to: 'parked', reason, snapshotId: snapshot.id, openQuestions: openQuestions.length },
  });

  return getTaskById(id);
}

/**
 * 恢复任务（resume）：parked → in_progress，返回恢复上下文（快照内容）
 */
export function resumeTask(id, opts = {}) {
  const db = getDB();
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!task) throw new Error(`任务 ${id} 不存在`);
  _assertTransition(task.status, 'in_progress');

  db.prepare(`UPDATE tasks SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?`).run(id);

  recordAudit({
    action: 'task.resume',
    actor: opts.actor || 'user',
    objectType: 'task',
    objectId: id,
    summary: `恢复任务「${task.subject}」`,
    detail: { from: task.status, to: 'in_progress', hasSnapshot: Boolean(task.context_snapshot_id) },
  });

  const snapshot = task.context_snapshot_id ? getSnapshotById(task.context_snapshot_id) : null;
  return {
    task: getTaskById(id),
    resumeContext: snapshot, // digest + artifact_ids + open_questions，供上层重建工作上下文
  };
}

/**
 * 放弃任务（abandon）：≠ deleted 软删，保留审计痕迹（默认 30 天后清理）
 */
export function abandonTask(id, opts = {}) {
  const db = getDB();
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!task) throw new Error(`任务 ${id} 不存在`);

  _assertTransition(task.status, 'abandoned');

  // 放弃前也落一份快照（审计用）
  createTaskSnapshot(id, 'manual', {
    digest: opts.digest || null,
    openQuestions: opts.openQuestions || [],
    openclawState: opts.openclawState || null,
  });

  db.prepare(`UPDATE tasks SET status = 'abandoned', updated_at = datetime('now') WHERE id = ?`).run(id);

  recordAudit({
    action: 'task.abandon',
    actor: opts.actor || 'user',
    objectType: 'task',
    objectId: id,
    summary: `放弃任务「${task.subject}」`,
    detail: { from: task.status, to: 'abandoned' },
  });

  return getTaskById(id);
}

/**
 * 重新排队（queue）：in_progress → pending 队尾（B 优先的场景）
 */
export function requeueTask(id) {
  return updateTask(id, { status: 'pending' });
}

// ========== v2：任务快照 ==========

/**
 * 创建任务快照
 * @param {string} taskId
 * @param {string} kind - park | manual | auto
 * @param {object} opts
 * @param {string} opts.digest - 摘要；缺省由任务字段规则生成
 * @param {string[]} opts.openQuestions - 未决问题
 * @param {object} opts.openclawState - OpenClaw 只读状态快照
 * @param {string[]} opts.artifactIds - 关联产物 id（P1 接 workspace_artifacts 后有真实数据）
 */
export function createTaskSnapshot(taskId, kind = 'manual', opts = {}) {
  const db = getDB();
  if (!SNAPSHOT_KINDS.includes(kind)) {
    throw new Error(`无效快照类型: ${kind}`);
  }
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!task) throw new Error(`任务 ${taskId} 不存在`);

  const digest = (opts.digest && opts.digest.trim()) || _buildRuleDigest(task);
  const id = randomUUID();
  db.prepare(`
    INSERT INTO task_snapshots (id, task_id, kind, messages_digest, artifact_ids, open_questions, openclaw_state)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, taskId, kind,
    _truncate(digest, INJECTION_BUDGET.maxDigestChars),
    JSON.stringify(opts.artifactIds || []),
    JSON.stringify(opts.openQuestions || []),
    opts.openclawState ? JSON.stringify(opts.openclawState) : null,
  );
  return getSnapshotById(id);
}

/**
 * 规则兜底摘要（无 LLM 时也能生成可用的恢复要点）
 */
function _buildRuleDigest(task) {
  const meta = task.metadata ? JSON.parse(task.metadata || '{}') : {};
  const parts = [
    `任务: ${task.subject}`,
    task.description ? `目标: ${task.description}` : null,
    `挂起时状态: ${task.status}`,
    meta.progress ? `进度: ${meta.progress}` : null,
  ].filter(Boolean);
  return parts.join('\n');
}

function _truncate(text, maxChars) {
  if (!text) return '';
  return text.length > maxChars ? text.slice(0, maxChars) + '…（已截断）' : text;
}

/**
 * 获取快照（解析 JSON 字段）
 */
export function getSnapshotById(snapshotId) {
  const db = getDB();
  const s = db.prepare('SELECT * FROM task_snapshots WHERE id = ?').get(snapshotId);
  if (!s) return null;
  return _formatSnapshot(s);
}

/**
 * 列出任务全部快照（新→旧）
 */
export function listSnapshots(taskId) {
  const db = getDB();
  const rows = db.prepare('SELECT * FROM task_snapshots WHERE task_id = ? ORDER BY created_at DESC').all(taskId);
  return rows.map(_formatSnapshot);
}

function _formatSnapshot(s) {
  return {
    id: s.id,
    taskId: s.task_id,
    kind: s.kind,
    digest: s.messages_digest,
    artifactIds: JSON.parse(s.artifact_ids || '[]'),
    openQuestions: JSON.parse(s.open_questions || '[]'),
    openclawState: s.openclaw_state ? JSON.parse(s.openclaw_state) : null,
    createdAt: s.created_at,
  };
}

// ========== v2：Session 映射（R3 强一致：TTL + 校验 + 降级） ==========

/**
 * 绑定 session → task（bridge plugin 首次上报 / switch-task 时调用）
 */
export function bindSession(sessionKey, taskId, conversationId = null) {
  const db = getDB();
  if (!sessionKey || !taskId) throw new Error('sessionKey 和 taskId 不能为空');
  const task = db.prepare('SELECT id, status FROM tasks WHERE id = ?').get(taskId);
  if (!task) throw new Error(`任务 ${taskId} 不存在`);

  db.prepare(`
    INSERT INTO session_map (session_key, task_id, conversation_id, last_seen_at, expires_at)
    VALUES (?, ?, ?, datetime('now'), datetime('now', '+${SESSION_MAP.ttlMs / 1000} seconds'))
    ON CONFLICT(session_key) DO UPDATE SET
      task_id = excluded.task_id,
      conversation_id = excluded.conversation_id,
      last_seen_at = datetime('now'),
      expires_at = excluded.expires_at
  `).run(sessionKey, taskId, conversationId);

  recordAudit({
    action: 'session.bind',
    actor: 'user',
    objectType: 'session',
    objectId: sessionKey,
    summary: `会话映射绑定 → 任务 ${taskId.slice(0, 8)}（TTL ${SESSION_MAP.ttlMs / 3600000}h）`,
    detail: { sessionKey, taskId, conversationId },
  });

  return { sessionKey, taskId, conversationId };
}

/**
 * 解析 session → 当前活动任务（R3 核心：任何不一致都降级返回 null，绝不注入错误上下文）
 * @returns {object|null} {task, conversationId, stale} 或 null
 */
export function resolveSessionTask(sessionKey) {
  const db = getDB();
  const row = db.prepare('SELECT * FROM session_map WHERE session_key = ?').get(sessionKey);
  if (!row) return null;

  // TTL 校验：过期 → stale（返回标记但不给任务，调用方据此决定是否续绑）
  const expired = new Date(row.expires_at + 'Z').getTime() < Date.now();
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(row.task_id);

  // 状态校验：任务没了 / 已终态（completed/abandoned/deleted）→ 降级
  const terminal = !task || ['completed', 'abandoned', 'deleted'].includes(task.status);
  if (expired || terminal) {
    return { stale: true, taskId: row.task_id, reason: expired ? 'expired' : (task ? 'terminal' : 'missing') };
  }
  return { stale: false, task: _formatTask(task), conversationId: row.conversation_id };
}

/**
 * touch 续期（bridge 每次成功上报调用；只对可续期状态续期）
 */
export function touchSession(sessionKey) {
  const db = getDB();
  const row = db.prepare(`
    UPDATE session_map SET last_seen_at = datetime('now'),
      expires_at = datetime('now', '+${SESSION_MAP.ttlMs / 1000} seconds')
    WHERE session_key = ?
      AND task_id IN (SELECT id FROM tasks WHERE status IN ('in_progress', 'parked'))
  `);
  return row.run(sessionKey).changes > 0;
}

/**
 * 解绑 session（任务终态 / 用户显式切换后清理）
 */
export function unbindSession(sessionKey) {
  const db = getDB();
  const removed = db.prepare('DELETE FROM session_map WHERE session_key = ?').run(sessionKey).changes > 0;
  if (removed) {
    recordAudit({
      action: 'session.unbind',
      actor: 'user',
      objectType: 'session',
      objectId: sessionKey,
      summary: '会话映射解绑',
      detail: { sessionKey },
    });
  }
  return removed;
}

/**
 * 清理过期映射（TTL cron 调用，轻量、可关）
 */
export function cleanupExpiredSessions() {
  const db = getDB();
  const info = db.prepare("DELETE FROM session_map WHERE expires_at < datetime('now')").run();
  return { removed: info.changes };
}

// ========== v2：任务切换协调（§4，统一入口逻辑） ==========

/**
 * 任务切换（switch-task 核心实现）
 *
 * 三种语义由调用方（用户原话）决定，LLM 不代决：
 *   park    - A 挂起（落快照），B 开始
 *   queue   - A 回 pending 队尾，B 开始
 *   abandon - A 放弃（落审计快照），B 开始
 *
 * toTask 为空时只处理 fromTask（不切换到新任务）。
 * 整个操作在单个事务里完成，避免"A 已 parked 但映射没切"的脏数据。
 *
 * @param {object} params
 * @param {string} params.fromTaskId
 * @param {object|null} params.toTask - {id} 已有任务 或 {subject, description,...} 新任务
 * @param {string} params.action - park | queue | abandon
 * @param {string} params.sessionKey - OpenClaw 会话（有则同步映射）
 * @param {object} params.openclawState - 只读快照 {mode, planState}
 */
export function switchTask(params) {
  const db = getDB();
  const {
    fromTaskId, toTask = null, action = 'park',
    sessionKey = null, openclawState = null,
    openQuestions = [], digest = null,
  } = params;

  // 单事务完成（better-sqlite3：任一步抛错整体回滚，避免脏数据）
  const run = db.transaction(() => {
    // 1. 处理 fromTask
    let fromTask = null;
    if (fromTaskId) {
      const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(fromTaskId);
      if (!t) throw new Error(`任务 ${fromTaskId} 不存在`);

      if (t.status === 'parked' && action === 'park') {
        // 已挂起的任务再被 park：无需重复挂快照（幂等，bridge/默认 action 场景不炸）
        fromTask = getTaskById(fromTaskId);
      } else if (['completed', 'abandoned', 'deleted'].includes(t.status)) {
        // 终态任务被切走：无事可做（保留终态，不复活不快照）
        fromTask = getTaskById(fromTaskId);
      } else if (action === 'park') {
        fromTask = parkTask(fromTaskId, { reason: 'user_switch', openQuestions, openclawState, digest });
      } else if (action === 'queue') {
        _assertTransition(t.status, 'pending');
        fromTask = requeueTask(fromTaskId);
      } else if (action === 'abandon') {
        fromTask = abandonTask(fromTaskId, { openclawState, openQuestions, digest });
      } else {
        throw new Error(`无效切换动作: ${action}（允许: park | queue | abandon）`);
      }
    }

    // 2. 处理 toTask
    let toTaskResult = null;
    if (toTask) {
      if (toTask.id) {
        const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(toTask.id);
        if (!t) throw new Error(`目标任务 ${toTask.id} 不存在`);
        toTaskResult = (t.status === 'parked')
          ? resumeTask(toTask.id).task                                   // 目标是挂起的 → 恢复
          : updateTask(toTask.id, { status: 'in_progress' });            // pending → in_progress
      } else {
        toTaskResult = createTask({ ...toTask, sessionKey });
        toTaskResult = startTask(toTaskResult.id);
      }
    }

    // 3. 同步 session 映射（如有）
    if (sessionKey) {
      if (toTaskResult) {
        bindSession(sessionKey, toTaskResult.id);
      } else {
        unbindSession(sessionKey);
      }
    }

    return { fromTask, toTask: toTaskResult };
  });

  const result = run();

  // 汇总审计（park/abandon 已各自记录，这里记切换全景：from → to + 映射变化）
  recordAudit({
    action: 'task.switch',
    actor: 'user',
    objectType: 'task',
    objectId: toTask?.id || result.toTask?.id || fromTaskId,
    summary: `切换任务：${fromTaskId ? `#${fromTaskId.slice(0, 8)}` : '（无）'} --[${action}]--> ${result.toTask ? `「${result.toTask.subject}」` : '（无目标任务，仅解绑）'}`,
    detail: {
      action,
      fromTaskId: fromTaskId || null,
      toTaskId: result.toTask?.id || null,
      toTaskSubject: result.toTask?.subject || null,
      sessionKey: sessionKey || null,
    },
  });

  return result;
}

/**
 * 获取任务统计信息
 */
export function getTaskStats() {
  const db = getDB();
  const stats = db.prepare(`
    SELECT
      COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
      COUNT(CASE WHEN status = 'in_progress' THEN 1 END) as in_progress,
      COUNT(CASE WHEN status = 'parked' THEN 1 END) as parked,
      COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
      COUNT(CASE WHEN status = 'abandoned' THEN 1 END) as abandoned,
      COUNT(CASE WHEN status != 'deleted' THEN 1 END) as total
    FROM tasks
  `).get();

  return {
    pending: stats.pending,
    inProgress: stats.in_progress,
    parked: stats.parked,
    completed: stats.completed,
    abandoned: stats.abandoned,
    total: stats.total,
  };
}
