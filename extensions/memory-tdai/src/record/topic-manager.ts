/**
 * Topic Manager: 议题管理模块
 *
 * 负责：
 * - 创建新议题
 * - 获取候选议题列表
 * - 更新议题状态
 * - 议题版本管理
 */

import type Database from "better-sqlite3";

// ============================
// Types
// ============================

export interface Topic {
  topic_id: number;
  topic_name: string;
  status: "discussing" | "consensus" | "stable";
  current_version: number;
  created_at: string;
  updated_at: string;
  archived: number;
}

export interface TopicCandidate {
  current_version: number;
  topic_id: number;
  topic_name: string;
  status: string;
}

interface Logger {
  debug?: (message: string) => void;
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

const TAG = "[memory-tdai][topic-manager]";

// ============================
// Core functions
// ============================

/**
 * 获取候选议题列表（用于 LLM 议题继承判断）
 * 返回最近活跃的非归档议题
 */
export function getCandidateTopics(
  db: Database.Database,
  limit = 20,
  logger?: Logger,
  sessionKey?: string
): TopicCandidate[] {
  try {
    const stmt = db.prepare(`
      SELECT topic_id, topic_name, status, current_version
      FROM topics t
      WHERE archived = 0 AND (? IS NULL OR EXISTS
        (SELECT 1 FROM l1_records r WHERE r.topic_id=t.topic_id AND r.session_key=?))
      ORDER BY updated_at DESC
      LIMIT ?
    `);
    const rows = stmt.all(sessionKey ?? null,sessionKey ?? null,limit) as TopicCandidate[];
    logger?.debug?.(`${TAG} Got ${rows.length} candidate topics`);
    return rows;
  } catch (err) {
    logger?.warn?.(`${TAG} Failed to get candidate topics: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

/**
 * 创建新议题
 * 返回新议题的 topic_id
 */
export function createTopic(
  db: Database.Database,
  topicName: string,
  status: "discussing" | "consensus" | "stable" = "discussing",
  logger?: Logger
): number {
  const now = new Date().toISOString();

  try {
    const stmt = db.prepare(`
      INSERT INTO topics (topic_name, status, current_version, created_at, updated_at, archived)
      VALUES (?, ?, 1, ?, ?, 0)
    `);
    const result = stmt.run(topicName, status, now, now);
    const topicId = result.lastInsertRowid as number;

    logger?.info(`${TAG} Created new topic #${topicId}: "${topicName}" (${status})`);
    return topicId;
  } catch (err) {
    logger?.error(`${TAG} Failed to create topic "${topicName}": ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}

/**
 * 更新议题状态和版本
 */
export function updateTopicStatus(
  db: Database.Database,
  topicId: number,
  newStatus: "discussing" | "consensus" | "stable",
  incrementVersion = false,
  logger?: Logger,
  expectedVersion?: number
): void {
  const now = new Date().toISOString();

  try {
    let stmt;
    if (incrementVersion) {
      stmt = db.prepare(`
        UPDATE topics
        SET status = ?, current_version = current_version + 1, updated_at = ?
        WHERE topic_id = ? AND (? IS NULL OR current_version = ?)
      `);
    } else {
      stmt = db.prepare(`
        UPDATE topics
        SET status = ?, updated_at = ?
        WHERE topic_id = ?
      `);
    }
    const change = incrementVersion
      ? stmt.run(newStatus, now, topicId, expectedVersion ?? null, expectedVersion ?? null)
      : stmt.run(newStatus, now, topicId);
    if (!change.changes) {
      logger?.warn?.("[tdai-v5] topic update skipped: stale or missing version");
      return;
    }
    logger?.debug?.(`${TAG} Updated topic #${topicId} to status=${newStatus}${incrementVersion ? " (version incremented)" : ""}`);
  } catch (err) {
    logger?.warn?.(`${TAG} Failed to update topic #${topicId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * 归档超过 N 天未更新的 stable 议题
 */
export function archiveStaleTopics(
  db: Database.Database,
  staleDays = 10,
  logger?: Logger
): number {
  const cutoffDate = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000).toISOString();

  try {
    const stmt = db.prepare(`
      UPDATE topics
      SET archived = 1
      WHERE status = 'stable'
        AND archived = 0
        AND updated_at < ?
    `);
    const result = stmt.run(cutoffDate);
    const count = result.changes;

    if (count > 0) {
      logger?.info(`${TAG} Archived ${count} stale topic(s) (no update for ${staleDays} days)`);
    }
    return count;
  } catch (err) {
    logger?.warn?.(`${TAG} Failed to archive stale topics: ${err instanceof Error ? err.message : String(err)}`);
    return 0;
  }
}

/**
 * 处理提取结果中的议题相关字段
 * - 为 topic_id="new" 的记忆创建新议题
 * - 更新议题状态
 * - 返回更新后的记忆列表（带有正确的 topic_id）
 */
export function processExtractionTopics(
  db: Database.Database,
  memories: Array<{
    record_id: string;
    content: string;
    type: string;
    topic_id?: string | number | null;
    topic_name?: string;
    status?: "discussing" | "consensus" | "stable";
    supersedes_topic_version?: number | null;
    superseded_reason?: string | null;
  }>,
  logger?: Logger
): Array<{
  record_id: string;
  resolved_topic_id: number | null;
  status: "discussing" | "consensus" | "stable";
  should_increment_version: boolean;
}> {
  const results: Array<{
    record_id: string;
    resolved_topic_id: number | null;
    status: "discussing" | "consensus" | "stable";
    should_increment_version: boolean;
  }> = [];

  for (const mem of memories) {
    // persona 类型不处理议题
    if (mem.type === "persona") {
      results.push({
        record_id: mem.record_id,
        resolved_topic_id: null,
        status: "stable",
        should_increment_version: false,
      });
      continue;
    }

    let resolvedTopicId: number | null = null;
    const status = mem.status || "stable";
    let shouldIncrement = false;

    // 处理 topic_id
    if (mem.topic_id === "new" || mem.topic_id === null || mem.topic_id === undefined) {
      // 创建新议题
      if (mem.topic_name) {
        resolvedTopicId = createTopic(db, mem.topic_name, status, logger);
      } else {
        // 从 content 推断议题名称（取前 60 字符）
        const inferredName = mem.content.slice(0, 60) + (mem.content.length > 60 ? "..." : "");
        resolvedTopicId = createTopic(db, inferredName, status, logger);
      }
    } else {
      // 继承现有议题
      resolvedTopicId = typeof mem.topic_id === "number" ? mem.topic_id : parseInt(String(mem.topic_id), 10);

      // 检查是否需要递增版本（结论覆盖）
      if (mem.supersedes_topic_version !== null && mem.supersedes_topic_version !== undefined) {
        shouldIncrement = true;
      }

      // 更新议题状态
      if (!isNaN(resolvedTopicId)) {
        updateTopicStatus(db, resolvedTopicId, status, shouldIncrement, logger, mem.supersedes_topic_version ?? undefined);
      }
    }

    results.push({
      record_id: mem.record_id,
      resolved_topic_id: isNaN(resolvedTopicId) ? null : resolvedTopicId,
      status,
      should_increment_version: shouldIncrement,
    });
  }

  return results;
}

/**
 * 获取议题的当前版本号
 */
export function getTopicVersion(
  db: Database.Database,
  topicId: number
): number {
  try {
    const stmt = db.prepare(`SELECT current_version FROM topics WHERE topic_id = ?`);
    const row = stmt.get(topicId) as { current_version: number } | undefined;
    return row?.current_version ?? 1;
  } catch {
    return 1;
  }
}
