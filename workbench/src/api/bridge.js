/**
 * v2 P2：workbench-bridge-plugin 专用内部 API
 *
 * 设计（《WorkBench完整技术方案-应用层架构v2定稿》§6）：
 * - bridge 是 OpenClaw 世界对 workbench 的唯一接触点，且保持 dumb：
 *   只传 sessionKey + 原始事件数据；所有映射解析、注入预算裁剪、
 *   产物归属全部由 workbench 应用层完成（路线 D：应用层主权）。
 * - 三个端点对应 bridge 的三个 hook：
 *     GET  /injection/:sessionKey  ← before_prompt_build（注入文本，预算内）
 *     POST /report                 ← agent_end（进度上报 + touch 续期）
 *     POST /artifact               ← after_tool_call（产物自动捕获）
 * - 失败模式（§6.4）：bridge 侧全部静默降级；本侧只做业务校验，
 *   错误一律 4xx/5xx + JSON error，bridge 不重试不阻塞对话流。
 */

import { Router } from 'express';
import {
  resolveSessionTask, touchSession, listSnapshots,
} from '../tasks/taskManager.js';
import { createArtifact, listArtifacts } from '../tasks/artifactManager.js';
import { INJECTION_BUDGET } from '../tasks/constants.js';
import { getDB } from '../db/connection.js';

const bridgeRouter = Router();

// bridge 上报的 content 单条上限（字符）。HTTP 层还有 express.json 10mb 限制。
const MAX_REPORT_CONTENT_CHARS = 200_000;

// ========== GET /api/bridge/injection/:sessionKey ==========
//
// before_prompt_build 调用。返回预算内的注入文本（R2：挤占 prompt 的对策）。
// 任何"无绑定 / 过期 / 终态"都返回 inject:false —— 宁可不注入，不注入错上下文。
bridgeRouter.get('/injection/:sessionKey', (req, res) => {
  try {
    const sessionKey = req.params.sessionKey;
    const resolved = resolveSessionTask(sessionKey);
    if (!resolved) return res.json({ inject: false, reason: 'unbound' });
    if (resolved.stale) return res.json({ inject: false, reason: resolved.reason });

    const task = resolved.task;
    const text = buildInjectionText(task, resolved.conversationId);
    res.json({ inject: true, taskId: task.id, status: task.status, text });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== POST /api/bridge/report ==========
//
// agent_end 调用。进度上报：touch 续期（R3 三件套之一）+ 任务心跳更新。
// P2 不做 auto-park 等策略动作（后续按需加，避免隐式状态漂移）。
//
// body: { sessionKey, success, error?, durationMs? }
bridgeRouter.post('/report', (req, res) => {
  try {
    const { sessionKey, success, error: errMsg, durationMs } = req.body || {};
    if (!sessionKey) return res.status(400).json({ error: 'sessionKey 不能为空' });

    const resolved = resolveSessionTask(sessionKey);
    if (!resolved) return res.json({ ok: false, reason: 'unbound' });
    if (resolved.stale) return res.json({ ok: false, reason: resolved.reason });

    // touch 只对 in_progress / parked 生效（终态不续期）
    const renewed = touchSession(sessionKey);

    // 心跳：更新任务 updated_at（不改变任何状态字段）
    const db = getDB();
    db.prepare("UPDATE tasks SET updated_at = datetime('now') WHERE id = ?").run(resolved.task.id);

    res.json({
      ok: true,
      renewed,
      taskId: resolved.task.id,
      status: resolved.task.status,
      reported: { success: !!success, error: errMsg || null, durationMs: durationMs ?? null },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ========== POST /api/bridge/artifact ==========
//
// after_tool_call 调用。产物自动捕获（lifecycle=ephemeral）。
// 绑定 session 时带 taskId/conversationId；未绑定时 workspaceKey=sessionKey 兜底，
// 配额闸门照常生效（M2 前缀约束由 createArtifact 内部强制）。
//
// body: { sessionKey, toolName, path?, content?, kind?, title? }
bridgeRouter.post('/artifact', (req, res) => {
  try {
    const { sessionKey, toolName, path, content, kind, title } = req.body || {};
    if (!sessionKey) return res.status(400).json({ error: 'sessionKey 不能为空' });
    if (!content && !path) return res.status(400).json({ error: 'content 与 path 至少提供一个' });

    const resolved = resolveSessionTask(sessionKey);
    const taskId = (!resolved || resolved.stale) ? null : resolved.task.id;
    const conversationId = (!resolved || resolved.stale) ? null : resolved.conversationId;

    // M2：bridge 自动捕获的产物统一 ws: 前缀（OpenClaw L2 场景块命名空间不冲突）
    const finalTitle = (title && title.trim())
      || ('ws:' + (path ? String(path).split('/').pop() : `auto-${toolName || 'artifact'}`));

    const truncated = typeof content === 'string'
      ? (content.length > MAX_REPORT_CONTENT_CHARS
          ? content.slice(0, MAX_REPORT_CONTENT_CHARS) + '…（bridge 上报截断）'
          : content)
      : content;

    const artifact = createArtifact({
      title: finalTitle,
      kind: kind || (toolName === 'edit' ? 'diff' : 'file'),
      content: truncated ?? null,
      path: path || null,
      taskId,
      conversationId,
      workspaceKey: taskId ? null : `ws:${sessionKey}`,   // 未绑定任务的兜底配额域
      lifecycle: 'ephemeral',
      summary: `bridge 自动捕获（tool=${toolName || 'unknown'}）`,
      tags: ['bridge', 'auto-captured'],
    });
    res.status(201).json(artifact);
  } catch (error) {
    // 配额超限 / M2 违规 / 参数错误 → 4xx，bridge 侧只记日志
    res.status(400).json({ error: error.message });
  }
});

// ========== GET /api/bridge/health ==========
bridgeRouter.get('/health', (req, res) => {
  res.json({ ok: true, service: 'workbench-bridge-api', ts: new Date().toISOString() });
});

// ========== 注入文本组装（R2：INJECTION_BUDGET 单点执行） ==========

/**
 * 组装预算内的工作空间注入文本。
 * 分段：任务标题/状态 → 相关产物（标题列表）→ 恢复要点（最新快照 digest）→ 未决问题。
 * 预算：digest ≤ 2500、产物 ≤ 8 条（标题 ≤80）、未决问题 ≤ 5、总长 ≤ 6000。
 */
function buildInjectionText(task, conversationId) {
  const b = INJECTION_BUDGET;
  const lines = [];

  lines.push(`[工作空间] 当前任务: ${task.subject}（${task.status}）`);

  // 相关产物：deliverable 优先，其次 working；只列标题
  const artifacts = listArtifacts({ taskId: task.id, limit: b.maxArtifactsListed * 3 })
    .filter(a => a.lifecycle === 'deliverable' || a.lifecycle === 'working')
    .slice(0, b.maxArtifactsListed);
  if (artifacts.length > 0) {
    const items = artifacts.map(a => {
      const t = (a.title || '').slice(0, b.maxArtifactTitleChars);
      return `- ${t} [${a.lifecycle}]`;
    });
    lines.push('相关产物:\n' + items.join('\n'));
  }

  // 恢复要点：最新快照 digest
  const snapshots = listSnapshots(task.id);
  if (snapshots.length > 0 && snapshots[0].digest) {
    lines.push('恢复要点:\n' + snapshots[0].digest);   // 落库时已按 maxDigestChars 截断
  }

  // 未决问题：≤ maxOpenQuestions
  const questions = (snapshots[0]?.openQuestions || []).slice(0, b.maxOpenQuestions);
  if (questions.length > 0) {
    lines.push('未决问题:\n' + questions.map(q => `- ${q}`).join('\n'));
  }

  let text = lines.join('\n\n');
  if (text.length > b.maxTotalChars) {
    text = text.slice(0, b.maxTotalChars) + '…（注入预算截断）';
  }
  return text;
}

export { bridgeRouter };
