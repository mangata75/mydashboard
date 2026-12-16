/**
 * 产物管理器 (Artifact Manager) — v2 P1
 *
 * 工作空间产物的一等公民管理（对应《WorkBench完整技术方案-应用层架构v2定稿》§3.3 §5）：
 * - 产物 CRUD：createArtifact / getArtifactById / listArtifacts
 * - 四生命周期：ephemeral | working | deliverable | archival
 * - 三道闸门：
 *     1. 入口配额（每会话 ephemeral ≤ 50、working ≤ 20，超额拒绝）
 *     2. TTL 自动清理（ephemeral 24h / working 任务终态后 7 天 / archival 1 年）
 *     3. 主动归档与提升（archive / promote）
 * - promote 单向门：写入 knowledge_documents 后 promoted_to_doc_id 写死，不可重复 promote
 * - M1 边界：产物不入 L0/L1（写入侧约定，bridge 只把 deliverable 供 L1 按需读取）
 *
 * 与 OpenClaw 零耦合：所有数据在 workbench 自己的 SQLite。
 */

import { getDB } from '../db/connection.js';
import { randomUUID, createHash } from 'crypto';
import { readFileSync } from 'fs';
import { resolve, isAbsolute } from 'path';
import { config } from '../config/index.js';
import { createDocument } from '../knowledge/knowledgeManager.js';
import { recordAudit } from '../audit/auditLog.js';
import {
  ARTIFACT_LIFECYCLES, ARTIFACT_TTL, ARTIFACT_QUOTAS,
  ARTIFACT_TITLE_PREFIXES, PROMOTABLE_LIFECYCLES,
} from './constants.js';

// ========== 产物 CRUD ==========

/**
 * 创建产物
 *
 * @param {object} params
 * @param {string} params.title - 标题（必须 ws: 或 task: 前缀，M2 命名空间约束）
 * @param {string} params.kind - file | code_snippet | analysis | plan | report | data
 * @param {string} [params.content] - 内容（有内容时计算 content_hash；只登记路径可不传）
 * @param {string} [params.path] - 物理路径（相对 workspace 根）
 * @param {string} [params.taskId] - 关联任务
 * @param {string} [params.conversationId] - 关联会话（配额按会话统计）
 * @param {string} [params.workspaceKey] - 工作空间归属（与 L1 归属键同源命名）
 * @param {string} [params.ownerExpertId] - 产出该产物的专家
 * @param {string} [params.lifecycle] - 默认 ephemeral（bridge 自动捕获的写文件产物）
 * @param {string} [params.summary] - 一句话摘要
 * @param {string[]} [params.tags] - 标签
 */
export function createArtifact(params) {
  const db = getDB();
  const {
    title,
    kind = 'file',
    content = null,
    path = null,
    taskId = null,
    workspaceKey = null,
    ownerExpertId = null,
    lifecycle = 'ephemeral',
    summary = null,
    tags = [],
  } = params;
  let conversationId = params.conversationId || null;

  if (!title || title.trim().length === 0) {
    throw new Error('产物标题不能为空');
  }
  if (!ARTIFACT_TITLE_PREFIXES.some(p => title.startsWith(p))) {
    throw new Error(`产物标题必须以 ${ARTIFACT_TITLE_PREFIXES.join(' 或 ')} 开头（M2 命名空间约束，避免与 OpenClaw L2 场景块命名冲突）`);
  }
  if (!ARTIFACT_LIFECYCLES.includes(lifecycle)) {
    throw new Error(`无效产物生命周期: ${lifecycle}（允许: ${ARTIFACT_LIFECYCLES.join(' | ')}）`);
  }
  if (!content && !path) {
    throw new Error('content 与 path 至少提供一个');
  }
  if (taskId) {
    const task = db.prepare('SELECT id FROM tasks WHERE id = ?').get(taskId);
    if (!task) throw new Error(`任务 ${taskId} 不存在`);
  }
  if (conversationId) {
    const conv = db.prepare('SELECT id FROM conversations WHERE id = ?').get(conversationId);
    if (!conv) {
      // bridge 捕获的产物可能没有 workbench 会话（如 OpenClaw 侧会话尚未映射）——降级为无会话关联，不阻断
      conversationId = null;
    }
  }

  // 第一道闸门：入口配额（按会话统计；无会话的按 workspace_key 统计；都没有则不限）
  _assertQuota(conversationId, workspaceKey, lifecycle);

  const id = randomUUID();
  const contentHash = content ? createHash('sha256').update(content).digest('hex') : null;
  const byteSize = content ? Buffer.byteLength(content, 'utf8') : 0;
  const expiresAt = _computeExpiresAt(lifecycle);

  db.prepare(`
    INSERT INTO workspace_artifacts
      (id, task_id, conversation_id, workspace_key, owner_expert_id, lifecycle, kind, path,
       content, content_hash, byte_size, title, summary, tags, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, taskId, conversationId, workspaceKey, ownerExpertId, lifecycle, kind, path,
    content, contentHash, byteSize, title.trim(), summary, JSON.stringify(tags), expiresAt,
  );

  return getArtifactById(id);
}

/**
 * 获取产物
 */
export function getArtifactById(id) {
  const db = getDB();
  const a = db.prepare('SELECT * FROM workspace_artifacts WHERE id = ?').get(id);
  return a ? _formatArtifact(a) : null;
}

/**
 * 产物列表
 * @param {object} options
 * @param {string} [options.lifecycle] - 生命周期过滤
 * @param {string} [options.taskId] - 任务过滤
 * @param {string} [options.conversationId] - 会话过滤
 * @param {string} [options.workspaceKey] - 工作空间过滤
 * @param {number} [options.limit]
 */
export function listArtifacts(options = {}) {
  const db = getDB();
  const { lifecycle = null, taskId = null, conversationId = null, workspaceKey = null, limit = 100 } = options;

  const conditions = [];
  const params = [];
  if (lifecycle) { conditions.push('lifecycle = ?'); params.push(lifecycle); }
  if (taskId) { conditions.push('task_id = ?'); params.push(taskId); }
  if (conversationId) { conditions.push('conversation_id = ?'); params.push(conversationId); }
  if (workspaceKey) { conditions.push('workspace_key = ?'); params.push(workspaceKey); }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT * FROM workspace_artifacts ${where} ORDER BY created_at DESC LIMIT ?
  `).all(...params, limit);
  return rows.map(_formatArtifact);
}

// ========== 主动治理：archive / promote ==========

/**
 * 归档产物（lifecycle → archival，TTL 重置为 1 年）
 * 支持批量：archiveTaskArtifacts(taskId) 归档某任务全部产物
 */
export function archiveArtifact(id) {
  const db = getDB();
  const a = db.prepare('SELECT * FROM workspace_artifacts WHERE id = ?').get(id);
  if (!a) throw new Error(`产物 ${id} 不存在`);
  if (a.promoted_to_doc_id) {
    throw new Error('已 promote 的产物由知识库管理，工作区侧不再归档（单向门）');
  }

  db.prepare(`
    UPDATE workspace_artifacts
    SET lifecycle = 'archival', expires_at = datetime('now', '+${ARTIFACT_TTL.archivalYears} years'), updated_at = datetime('now')
    WHERE id = ?
  `).run(id);

  recordAudit({
    action: 'artifact.archive',
    actor: 'user',
    objectType: 'artifact',
    objectId: id,
    summary: `归档产物「${a.title}」（archival，${ARTIFACT_TTL.archivalYears} 年）`,
    detail: { from: a.lifecycle, to: 'archival', taskId: a.task_id },
  });

  return getArtifactById(id);
}

/**
 * 归档某任务全部未 promote 产物（/workspace archive all --completed 的实现）
 */
export function archiveTaskArtifacts(taskId) {
  const db = getDB();
  const rows = db.prepare(`
    SELECT id FROM workspace_artifacts WHERE task_id = ? AND promoted_to_doc_id IS NULL
  `).all(taskId);
  for (const r of rows) archiveArtifact(r.id);
  return { archived: rows.length };
}

/**
 * 提升产物进知识库（promote 单向门）
 *
 * 1. 校验生命周期在 PROMOTABLE_LIFECYCLES 内（ephemeral/archival 不可直接 promote）
 * 2. 已 promote 的拒绝（promoted_to_doc_id 写死）
 * 3. 写入 knowledge_documents（source='workspace_promote'，走现有自动索引）
 * 4. 产物 lifecycle → archival；此后工作区清理不影响知识库文档
 *
 * @param {string} id - 产物 ID
 * @param {object} [opts] - { content（覆盖内容）, category, tags }
 */
export function promoteArtifact(id, opts = {}) {
  const db = getDB();
  const a = db.prepare('SELECT * FROM workspace_artifacts WHERE id = ?').get(id);
  if (!a) throw new Error(`产物 ${id} 不存在`);
  if (a.promoted_to_doc_id) {
    throw new Error(`产物已提升为知识文档 ${a.promoted_to_doc_id}（promote 单向门，不可重复）`);
  }
  if (!PROMOTABLE_LIFECYCLES.includes(a.lifecycle)) {
    throw new Error(`生命周期 ${a.lifecycle} 不可提升（允许: ${PROMOTABLE_LIFECYCLES.join(' | ')}；ephemeral 请先转 working/deliverable）`);
  }

  // 内容来源：显式覆盖 > 产物内联 content > path 文件读取
  let content = opts.content || a.content || null;
  if (!content && a.path) {
    // 只登记了路径的产物：读文件内容（相对路径基于 workbench 根，防越界）
    content = _readArtifactFile(a.path);
  }
  if (!content) {
    throw new Error('产物无内容可提升（未存储 content 且 path 不可读），请通过 opts.content 提供');
  }

  // 单事务：文档创建 + 产物标记，任一步失败整体回滚
  const run = db.transaction(() => {
    const doc = createDocument({
      title: a.title,
      content,
      source: 'workspace_promote',
      category: opts.category || '工作空间产物',
      tags: opts.tags || JSON.parse(a.tags || '[]'),
    });
    db.prepare(`
      UPDATE workspace_artifacts
      SET promoted_to_doc_id = ?, lifecycle = 'archival',
          expires_at = datetime('now', '+${ARTIFACT_TTL.archivalYears} years'), updated_at = datetime('now')
      WHERE id = ?
    `).run(doc.id, id);
    return doc;
  });

  const doc = run();

  recordAudit({
    action: 'artifact.promote',
    actor: 'user',
    objectType: 'artifact',
    objectId: id,
    summary: `产物「${a.title}」提升为知识文档（单向门）`,
    detail: {
      taskId: a.task_id,
      from: a.lifecycle,
      documentId: doc.id,
      documentTitle: doc.title,
      contentBytes: content.length,
    },
  });

  return { artifact: getArtifactById(id), document: doc };
}

// ========== TTL 自动清理（第二道闸门，供 cron 调用） ==========

/**
 * 清理过期产物。规则：
 * - ephemeral：expires_at（创建后 24h）到期 → 删除
 * - working：任务已终态（completed/abandoned/deleted）且终态超过 N 天 → 删除
 * - archival：expires_at（归档后 1 年）到期 → 删除
 * - deliverable / 已 promote：永不自动清理
 *
 * @returns {{removed: number, breakdown: object}}
 */
export function cleanupExpiredArtifacts() {
  const db = getDB();
  const breakdown = {};

  // 1. expires_at 直接到期的（ephemeral + archival；deliverable / 已 promote 永不自动清）
  const info1 = db.prepare(`
    DELETE FROM workspace_artifacts
    WHERE expires_at IS NOT NULL AND expires_at < datetime('now')
      AND lifecycle IN ('ephemeral', 'archival')
      AND promoted_to_doc_id IS NULL
  `).run();
  breakdown.byExpiresAt = info1.changes;

  // 2. working：关联任务已终态且终态超过 N 天（未关联任务的 working 不清，等终态）
  const info2 = db.prepare(`
    DELETE FROM workspace_artifacts
    WHERE lifecycle = 'working' AND promoted_to_doc_id IS NULL
      AND task_id IS NOT NULL
      AND task_id IN (
        SELECT id FROM tasks
        WHERE status IN ('completed', 'abandoned', 'deleted')
          AND updated_at < datetime('now', '-${ARTIFACT_TTL.workingAfterTerminalDays} days')
      )
  `).run();
  breakdown.workingAfterTerminal = info2.changes;

  const removed = info1.changes + info2.changes;
  if (removed > 0) {
    recordAudit({
      action: 'artifact.ttl_cleanup',
      actor: 'cron',
      objectType: 'artifact',
      objectId: null,
      summary: `TTL 清理：删除 ${removed} 个过期产物`,
      detail: { removed, breakdown },
    });
  }

  return { removed, breakdown };
}

// ========== 统计 ==========

/**
 * 工作空间统计（配额水位 + 总量）
 */
export function getWorkspaceStats(conversationId = null, workspaceKey = null) {
  const db = getDB();
  const scopeCond = conversationId
    ? 'conversation_id = ?'
    : (workspaceKey ? 'workspace_key = ?' : null);

  const countBy = (lifecycle) => {
    if (scopeCond) {
      return db.prepare(`SELECT COUNT(*) as c FROM workspace_artifacts WHERE lifecycle = ? AND ${scopeCond}`)
        .get(lifecycle, ...(scopeCond ? [conversationId || workspaceKey] : [])).c;
    }
    return db.prepare('SELECT COUNT(*) as c FROM workspace_artifacts WHERE lifecycle = ?').get(lifecycle).c;
  };

  const totalBytes = db.prepare('SELECT COALESCE(SUM(byte_size), 0) as s FROM workspace_artifacts').get().s;
  const promoted = db.prepare('SELECT COUNT(*) as c FROM workspace_artifacts WHERE promoted_to_doc_id IS NOT NULL').get().c;

  return {
    scope: conversationId ? { conversationId } : (workspaceKey ? { workspaceKey } : { global: true }),
    counts: {
      ephemeral: countBy('ephemeral'),
      working: countBy('working'),
      deliverable: countBy('deliverable'),
      archival: countBy('archival'),
    },
    quotas: ARTIFACT_QUOTAS,
    totalBytes,
    promotedCount: promoted,
  };
}

// ========== 辅助 ==========

/**
 * 入口配额校验（第一道闸门）
 * 配额按"会话"统计（无会话按 workspace_key；两者都无则不限额——系统内部产物）
 */
function _assertQuota(conversationId, workspaceKey, lifecycle) {
  const db = getDB();
  const quota = ARTIFACT_QUOTAS[lifecycle];
  if (!quota) return;

  let count = null;
  if (conversationId) {
    count = db.prepare('SELECT COUNT(*) as c FROM workspace_artifacts WHERE conversation_id = ? AND lifecycle = ?')
      .get(conversationId, lifecycle).c;
  } else if (workspaceKey) {
    count = db.prepare('SELECT COUNT(*) as c FROM workspace_artifacts WHERE workspace_key = ? AND lifecycle = ?')
      .get(workspaceKey, lifecycle).c;
  }
  if (count !== null && count >= quota) {
    throw new Error(`产物配额超限：${conversationId || workspaceKey} 的 ${lifecycle} 产物已达 ${quota}，请先归档（archive）或提升（promote）`);
  }
}

/**
 * TTL 计算：只有 ephemeral 在创建时定 expires_at（JS 计算实际时间，格式与 SQLite datetime 对齐）；
 * working 的清理依赖任务终态时间（cleanupExpiredArtifacts 里 JOIN 判断）；
 * deliverable / promoted 不自动清；archival 在归档时定 1 年。
 */
function _computeExpiresAt(lifecycle) {
  if (lifecycle === 'ephemeral') {
    const d = new Date(Date.now() + ARTIFACT_TTL.ephemeralHours * 3600 * 1000);
    return d.toISOString().slice(0, 19).replace('T', ' '); // 'YYYY-MM-DD HH:MM:SS'（UTC，与 datetime('now') 同基准）
  }
  return null;
}

/**
 * 读取产物文件（只允许 workbench 根目录内的相对路径，防路径穿越）
 */
function _readArtifactFile(relPath) {
  if (!relPath || isAbsolute(relPath) || relPath.includes('..')) {
    return null;
  }
  try {
    const abs = resolve(config.paths.root, relPath);
    if (!abs.startsWith(resolve(config.paths.root))) return null;
    return readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function _formatArtifact(a) {
  return {
    id: a.id,
    taskId: a.task_id,
    conversationId: a.conversation_id,
    workspaceKey: a.workspace_key,
    ownerExpertId: a.owner_expert_id,
    lifecycle: a.lifecycle,
    kind: a.kind,
    path: a.path,
    content: a.content,
    contentHash: a.content_hash,
    byteSize: a.byte_size,
    title: a.title,
    summary: a.summary,
    tags: a.tags ? JSON.parse(a.tags) : [],
    expiresAt: a.expires_at,
    promotedToDocId: a.promoted_to_doc_id,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
  };
}
