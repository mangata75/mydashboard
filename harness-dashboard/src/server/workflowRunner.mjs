/**
 * workflowRunner - 工作流服务（复刻自 WorkBuddy DSL 引擎）
 *
 * 功能：
 * - 列出可用工作流（workflows/ 目录扫描 + meta 解析）
 * - 启动工作流（vm sandbox 执行 DSL，mock/LLM agent）
 * - 运行历史（内存保留最近 N 条）
 * - 进度广播（workflowProgress → WebSocket 推送）
 *
 * 集成方式：server.mjs 挂载 /api/workflows* 路由
 */

import { readdirSync } from 'fs'
import { join } from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import { runWorkflow } from './workflow/runner.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const WORKFLOWS_DIR = join(__dirname, 'workflow', 'workflows')

// 运行历史（内存保留最近 20 条）
const RUN_HISTORY = []
const MAX_HISTORY = 20

// 活跃运行
const ACTIVE_RUNS = new Map()

/**
 * 列出可用工作流
 * @returns {Array<{name, description, whenToUse, phases}>}
 */
export function listWorkflows() {
  const files = readdirSync(WORKFLOWS_DIR).filter((f) => f.endsWith('.workflow.js'))
  return files.map((f) => {
    const name = f.replace('.workflow.js', '')
    // 从 runner 提取 meta
    const { readFileSync } = require('node:fs')
    const src = readFileSync(join(WORKFLOWS_DIR, f), 'utf8')
    const m = src.match(/export\s+const\s+meta\s*=\s*(\{[\s\S]*?\n\})/)
    let meta = {}
    if (m) {
      try { meta = new Function(`return (${m[1]})`)() } catch { meta = {} }
    }
    return { name, ...meta }
  })
}

// createRequire 兼容
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

/**
 * 启动工作流
 * @param {string} name 工作流名
 * @param {string|object} args 参数
 * @param {object} [opts] { wsBroadcast: function, timeoutMs }
 * @returns {Promise<{runId, workflowName, result, timeline}>}
 */
export async function runWorkflowByName(name, args = '', opts = {}) {
  const wsBroadcast = opts.wsBroadcast
  const runId = `wf_${Date.now().toString(36)}`

  // sink: 进度信号 → 广播 + 记入运行对象
  const sink = (rec) => {
    const run = ACTIVE_RUNS.get(runId)
    if (run) run.timeline.push(rec)
    if (wsBroadcast) {
      try { wsBroadcast(runId, { ...rec, wfRunId: runId }) } catch (e) { console.error('[workflow] broadcast error:', e.message) }
    }
  }

  const runEntry = { runId, workflowName: name, status: 'running', startedAt: Date.now(), args, timeline: [], result: null, error: null }
  ACTIVE_RUNS.set(runId, runEntry)
  RUN_HISTORY.unshift(runEntry)
  if (RUN_HISTORY.length > MAX_HISTORY) RUN_HISTORY.length = MAX_HISTORY

  try {
    const { result, meta, progress } = await runWorkflow(name, args, { sink })
    runEntry.status = 'finished'
    runEntry.finishedAt = Date.now()
    runEntry.result = result
    runEntry.meta = meta
    runEntry.durationMs = Date.now() - runEntry.startedAt
    return runEntry
  } catch (err) {
    runEntry.status = 'failed'
    runEntry.finishedAt = Date.now()
    runEntry.error = String(err.message || err)
    throw err
  } finally {
    // 保留 runEntry 在 history 中
  }
}

/**
 * 获取运行历史
 */
export function getRunHistory() {
  return RUN_HISTORY.map((r) => ({
    runId: r.runId,
    workflowName: r.workflowName,
    status: r.status,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    durationMs: r.durationMs,
    args: typeof r.args === 'string' ? r.args.slice(0, 100) : JSON.stringify(r.args)?.slice(0, 100),
    timelineCount: r.timeline.length,
    error: r.error,
  }))
}

/**
 * 获取单次运行详情（含完整 timeline + 结果）
 */
export function getRunDetail(runId) {
  return RUN_HISTORY.find((r) => r.runId === runId) || null
}
