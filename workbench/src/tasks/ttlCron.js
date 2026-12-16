/**
 * TTL 清理 cron — v2 P1（§5.2 第二道闸门）
 *
 * 设计约束（吸取"5 分钟健康检查 cron 太重被删"的教训）：
 * - 默认 1 小时一次，轻量
 * - WORKBENCH_TTL_CRON=off 完全关闭
 * - 单次执行全 try-catch：清理失败只记日志，绝不影响主服务
 * - 无 DB 写入时（无过期数据）零成本退出
 *
 * 清理内容：
 * - session_map 过期映射（R3）
 * - workspace_artifacts 过期产物（ephemeral 24h / working 任务终态后 7 天 / archival 1 年）
 */

import { TTL_CRON } from './constants.js';
import { cleanupExpiredSessions } from './taskManager.js';
import { cleanupExpiredArtifacts } from './artifactManager.js';
import { recordAudit } from '../audit/auditLog.js';

let timer = null;

/**
 * 启动 TTL cron
 * @param {object} [opts] - { intervalMs }（默认 TTL_CRON.defaultIntervalMs）
 */
export function startTtlCron(opts = {}) {
  const enabled = process.env.WORKBENCH_TTL_CRON !== 'off' && TTL_CRON.enabledByDefault;
  if (!enabled) {
    console.log('[TTL-Cron] 已通过 WORKBENCH_TTL_CRON=off 关闭');
    return false;
  }
  if (timer) return true; // 已在运行（幂等）

  const intervalMs = opts.intervalMs || TTL_CRON.defaultIntervalMs;
  timer = setInterval(() => {
    try {
      runTtlCleanup();
    } catch (e) {
      console.error('[TTL-Cron] 清理失败（忽略，下次重试）:', e.message);
    }
  }, intervalMs);
  timer.unref(); // 不阻止进程退出
  console.log(`[TTL-Cron] 已启动，间隔 ${Math.round(intervalMs / 60000)} 分钟（WORKBENCH_TTL_CRON=off 可关）`);

  recordAudit({
    action: 'cron.start',
    actor: 'system',
    objectType: 'cron',
    objectId: 'ttl-cron',
    summary: `TTL cron 启动（间隔 ${Math.round(intervalMs / 60000)} 分钟）`,
    detail: { intervalMs },
  });
  return true;
}

/**
 * 停止 TTL cron
 */
export function stopTtlCron() {
  if (timer) {
    clearInterval(timer);
    timer = null;
    console.log('[TTL-Cron] 已停止');
    recordAudit({
      action: 'cron.stop',
      actor: 'user',
      objectType: 'cron',
      objectId: 'ttl-cron',
      summary: 'TTL cron 手动停止',
    });
  }
}

/**
 * 执行一轮清理（也可手动调用，如 POST /api/workspace/ttl-cleanup/run）
 */
export function runTtlCleanup() {
  const sessions = cleanupExpiredSessions();
  const artifacts = cleanupExpiredArtifacts();
  const total = sessions.removed + artifacts.removed;
  if (total > 0) {
    console.log(`[TTL-Cron] 清理完成：session_map ${sessions.removed} 条，产物 ${artifacts.removed} 个`);
  }
  return { sessions, artifacts, total };
}

/**
 * cron 是否在运行（状态查询用）
 */
export function isTtlCronRunning() {
  return timer !== null;
}
