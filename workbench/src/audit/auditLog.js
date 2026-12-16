/**
 * 操作审计日志（v2 P4）
 *
 * 职责：关键动作一行一条 append-only 记录，只增不改不删。
 * 铁律：
 * 1. 审计写入失败绝不影响主流程（try-catch 吞掉，console.error 提醒）——审计是旁路，不是闸门。
 * 2. detail 必须可 JSON 序列化；不可序列化的值直接丢弃，不让一行日志炸掉业务。
 * 3. summary 是给人看的一句话；detail 是给排查用的完整上下文。
 */

import { getDB } from '../db/connection.js';

const MAX_SUMMARY_LEN = 500;
const MAX_DETAIL_LEN = 20000;

/**
 * 写一条审计日志（安全旁路，永不抛错）
 * @param {object} entry
 * @param {string} entry.action - 动作名（见 schema 注释白名单）
 * @param {string} [entry.actor] - user | bridge | cron | system
 * @param {string} [entry.objectType] - task | artifact | session | pipeline | cron
 * @param {string} [entry.objectId]
 * @param {string} [entry.summary] - 人话一句话
 * @param {object} [entry.detail] - JSON 上下文
 */
export function recordAudit(entry) {
  try {
    const {
      action,
      actor = 'system',
      objectType = null,
      objectId = null,
      summary = '',
      detail = null,
    } = entry || {};

    if (!action || typeof action !== 'string') {
      console.error('[audit] recordAudit 缺少 action，忽略:', entry);
      return;
    }

    const db = getDB();
    let detailStr = null;
    if (detail != null) {
      try {
        detailStr = JSON.stringify(detail);
      } catch {
        detailStr = JSON.stringify({ unserializable: true, keys: Object.keys(detail || {}) });
      }
      if (detailStr && detailStr.length > MAX_DETAIL_LEN) {
        detailStr = JSON.stringify({ truncated: true, head: detailStr.slice(0, MAX_DETAIL_LEN) });
      }
    }

    db.prepare(`
      INSERT INTO audit_log (action, actor, object_type, object_id, summary, detail)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      action,
      actor,
      objectType,
      objectId,
      String(summary || '').slice(0, MAX_SUMMARY_LEN),
      detailStr
    );
  } catch (err) {
    // 旁路铁律：审计失败不影响业务
    console.error('[audit] 写入失败（已忽略）:', err.message);
  }
}

/**
 * 查询审计日志
 * @param {object} [opts]
 * @param {string} [opts.action] - 精确动作名（可前缀匹配，传 'task.' 匹配所有任务动作）
 * @param {string} [opts.objectType]
 * @param {string} [opts.objectId]
 * @param {number} [opts.limit=100] - 默认 100，最大 500
 * @param {number} [opts.offset=0]
 * @returns {{total: number, items: Array}}
 */
export function queryAudit(opts = {}) {
  const db = getDB();
  const { action, objectType, objectId } = opts;
  const limit = Math.min(Math.max(parseInt(opts.limit, 10) || 100, 1), 500);
  const offset = Math.max(parseInt(opts.offset, 10) || 0, 0);

  const where = [];
  const params = [];
  if (action) {
    // 支持前缀：'task.' → LIKE 'task.%'
    if (action.endsWith('.')) {
      where.push("action LIKE ?");
      params.push(`${action}%`);
    } else {
      where.push('action = ?');
      params.push(action);
    }
  }
  if (objectType) { where.push('object_type = ?'); params.push(objectType); }
  if (objectId) { where.push('object_id = ?'); params.push(objectId); }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM audit_log ${whereSql}`).get(...params).n;
  const items = db.prepare(`
    SELECT id, action, actor, object_type, object_id, summary, detail, created_at
    FROM audit_log ${whereSql}
    ORDER BY id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  return {
    total,
    items: items.map((r) => ({
      ...r,
      objectType: r.object_type,
      objectId: r.object_id,
      createdAt: r.created_at,
      detail: r.detail ? safeParse(r.detail) : null,
      object_type: undefined,
      object_id: undefined,
      created_at: undefined,
    })),
  };
}

/**
 * 审计动作分布（监控面板用）：各 action 的近 N 天计数
 * @param {number} [days=7]
 */
export function auditActionStats(days = 7) {
  const db = getDB();
  return db.prepare(`
    SELECT action, COUNT(*) AS count
    FROM audit_log
    WHERE created_at >= datetime('now', ?)
    GROUP BY action
    ORDER BY count DESC
  `).all(`-${Math.max(1, days)} days`);
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return { raw: String(s).slice(0, 200) }; }
}
