// runner.js — WorkBuddy 工作流 DSL 执行器（复刻核心）
// 原理（从破解提取）：
//   工作流 = 顶层函数调用脚本（phase/agent/pipeline/parallel/log 为全局原语）
//   在 Node vm sandbox 中执行，注入 DSL 全局 + args + meta
//   顶层 return 捕获为工作流结果；phase() 广播 workflowProgress

import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline, parallel, flatDeep } from './pipeline.js'
import { agent } from './agent.js'
import { WorkflowProgress } from './progress.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const WORKFLOWS_DIR = join(__dirname, 'workflows')

/**
 * 解析 workflow 源码的 meta（export const meta = {...}）
 */
function extractMeta(src) {
  const m = src.match(/export\s+const\s+meta\s*=\s*(\{[\s\S]*?\n\})/)
  if (!m) return null
  try {
    // 用 Function 求值对象字面量（元数据纯静态，无执行风险）
    return new Function(`return (${m[1]})`)()
  } catch {
    return null
  }
}

/**
 * 转换源码：去掉 ESM export，使其可在 vm 脚本上下文执行
 */
function transformSource(src) {
  return src
    .replace(/export\s+const\s+meta\s*=\s*/, 'const meta = ')
    .replace(/^export\s+/gm, '') // 兜底去其他 export
}

/**
 * 执行一个工作流
 * @param {string} workflowName 工作流名（对应 workflows/<name>.workflow.js）
 * @param {string|object} args 工作流参数
 * @param {{sink?: Function}} opts 进度信号回调
 * @returns {Promise<{result: any, meta: object, progress: WorkflowProgress, timeline: object[]}>}
 */
export async function runWorkflow(workflowName, args = '', opts = {}) {
  const path = join(WORKFLOWS_DIR, `${workflowName}.workflow.js`)
  const src = readFileSync(path, 'utf8')

  const meta = extractMeta(src)
  const progress = new WorkflowProgress({
    runId: `run_${Date.now().toString(36)}`,
    workflowName,
    phases: meta?.phases?.map((p) => p.title) || [],
    sink: opts.sink,
  })

  // ─── Sandbox 全局：DSL 原语 + args + 工具 ───
  const sandbox = {
    console,
    args,
    meta, // 供脚本内引用（deep-research 不直接引，保留）
    phase: (name) => {
      progress.phaseStarted(name)
      return undefined
    },
    log: (msg) => {
      console.log(`[wf:${workflowName}] ${msg}`)
      progress._emit('log', { message: String(msg) })
    },
    agent: async (prompt, agentOpts) => {
      progress._emit('agent_call', { label: agentOpts?.label || 'unnamed', phase: agentOpts?.phase || '' })
      return agent(prompt, agentOpts)
    },
    pipeline,
    parallel,
    flatDeep,
    URL, // deep-research 用 new URL()
    // sandbox 需要的少量内建：结构化工具函数也可注入
  }

  vm.createContext(sandbox)

  // ─── 执行：包成 async 函数，捕获顶层 return ───
  progress.runStarted()
  const transformed = transformSource(src)
  // 注意：脚本内顶层 `return xxx` 需在函数体内才合法；且顶层 await 需要 async
  const wrapper = `(async () => {\n${transformed}\n})()`
  try {
    const result = await vm.runInContext(wrapper, sandbox, {
      filename: `${workflowName}.workflow.js`,
      timeout: opts.timeoutMs || 300_000,
    })
    progress.runFinished(result)
    return { result, meta, progress, timeline: progress.timeline }
  } catch (err) {
    progress.runFailed(err)
    throw err
  }
}

/**
 * 列出所有可用工作流（从 workflows/ 目录扫描）
 */
export function listWorkflows() {
  const { readdirSync } = require('node:fs')
  const files = readdirSync(WORKFLOWS_DIR).filter((f) => f.endsWith('.workflow.js'))
  return files.map((f) => {
    const name = f.replace('.workflow.js', '')
    const meta = extractMeta(readFileSync(join(WORKFLOWS_DIR, f), 'utf8'))
    return { name, ...meta }
  })
}

// 兼容 createRequire（listWorkflows 用）
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
