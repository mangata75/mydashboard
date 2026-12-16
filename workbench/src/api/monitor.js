/**
 * 审计 + 监控 API（v2 P4）
 *
 * - auditRouter（/api/audit）：审计日志查询（列表 / 动作分布 / 按对象追溯）
 * - monitorRouter（/api/monitor）：系统健康聚合视图（任务分布 / 产物水位 / TTL cron /
 *   session 映射 / pipeline 成功率 / DB 大小），监控面板一次拉取。
 */

import { Router } from 'express';
import { statSync } from 'fs';
import { getDB } from '../db/connection.js';
import { config } from '../config/index.js';
import { queryAudit, auditActionStats } from '../audit/auditLog.js';
import { getTaskStats } from '../tasks/taskManager.js';
import { getWorkspaceStats } from '../tasks/artifactManager.js';
import { isTtlCronRunning } from '../tasks/ttlCron.js';
import { TTL_CRON } from '../tasks/constants.js';

// ========== 审计 ==========

export const auditRouter = Router();

// GET /api/audit - 分页查询（支持 action 前缀 / objectType / objectId 过滤）
auditRouter.get('/', (req, res) => {
  try {
    const { action, objectType, objectId, limit, offset } = req.query;
    const result = queryAudit({
      action: action || undefined,
      objectType: objectType || undefined,
      objectId: objectId || undefined,
      limit: limit ? Number(limit) : 100,
      offset: offset ? Number(offset) : 0,
    });
    res.json(result);
  } catch (error) {
    console.error('[API] /audit 错误:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/audit/actions - 动作分布（近 N 天，默认 7）
auditRouter.get('/actions', (req, res) => {
  try {
    const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 90);
    res.json({ days, items: auditActionStats(days) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== 监控 ==========

export const monitorRouter = Router();

// GET /api/monitor/overview - 聚合健康视图（监控面板一次拉取）
monitorRouter.get('/overview', (req, res) => {
  try {
    const db = getDB();

    // DB 文件大小
    let dbBytes = null;
    try {
      dbBytes = statSync(config.db.path).size;
    } catch { /* 测试库可能未落盘到该路径 */ }

    // session 映射
    const sessions = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN expires_at < datetime('now') THEN 1 ELSE 0 END) AS expired
      FROM session_map
    `).get();

    // 近 7 天 pipeline 成功率
    const pipeline7d = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
      FROM pipeline_runs
      WHERE created_at >= datetime('now', '-7 days')
    `).get();

    // 近 7 天各动作审计量
    const audit7d = auditActionStats(7);

    // 会话数（聊天域）
    const conversations = db.prepare('SELECT COUNT(*) AS c FROM conversations').get().c;

    res.json({
      uptimeSec: Math.round(process.uptime()),
      nodeVersion: process.version,
      dbBytes,
      tasks: getTaskStats(),
      workspace: getWorkspaceStats(),
      sessions: {
        total: sessions.total || 0,
        expired: sessions.expired || 0,
        active: (sessions.total || 0) - (sessions.expired || 0),
      },
      ttlCron: {
        running: isTtlCronRunning(),
        envDisabled: process.env.WORKBENCH_TTL_CRON === 'off' || !TTL_CRON.enabledByDefault,
        intervalMinutes: Math.round(TTL_CRON.defaultIntervalMs / 60000),
      },
      pipeline7d: {
        total: pipeline7d.total || 0,
        completed: pipeline7d.completed || 0,
        successRate: pipeline7d.total ? +(pipeline7d.completed / pipeline7d.total).toFixed(3) : null,
      },
      conversations,
      audit7d,
    });
  } catch (error) {
    console.error('[API] /monitor/overview 错误:', error);
    res.status(500).json({ error: error.message });
  }
});
