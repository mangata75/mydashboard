/**
 * WorkflowPanel — 工作流执行面板（复刻自 WorkBuddy workflowProgress 交互模式）
 *
 * 功能：
 * - 可用工作流列表（/api/workflows）
 * - 输入 args + 启动运行（POST /api/workflows/run）
 * - 五阶段进度状态机（Scope→Search→Fetch→Verify→Synthesize）
 * - 实时进度（WebSocket /ws 订阅 workflowProgress 事件）
 * - 运行历史 + 结果 Markdown 渲染
 */

import { useEffect, useRef, useState, useCallback } from 'react'

// API base path（含 token hash）
function getApiBase(): string {
  const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
  return match ? match[1] + '/api' : '/wb/api'
}

// 简单 Markdown 渲染（#标题/粗体/列表/斜体/分隔线）
function renderMarkdown(md: string): string {
  if (!md) return ''
  return md
    .split('\n')
    .map((line) => {
      const t = line.trim()
      if (t.startsWith('# ')) return `<h2 class="text-[16px] font-bold text-zinc-800 mt-4 mb-1">${t.slice(2)}</h2>`
      if (t.startsWith('## ')) return `<h3 class="text-[16px] font-semibold text-zinc-800 mt-3 mb-1">${t.slice(3)}</h3>`
      if (t.startsWith('### ')) return `<h4 class="text-[14px] font-semibold text-zinc-800 mt-2 mb-0.5">${t.slice(4)}</h4>`
      if (t.startsWith('- ')) return `<div class="text-[13px] text-zinc-600 ml-3">• ${t.slice(2)}</div>`
      if (t.startsWith('*Stats:')) return `<div class="text-[11px] text-zinc-400 mt-2 italic">${t.replace(/\*/g, '')}</div>`
      if (t.startsWith('---')) return `<hr class="my-2 border-zinc-200">`
      if (t.startsWith('**')) return `<div class="text-[13px] font-semibold text-zinc-700 mt-1">${t.replace(/\*\*/g, '')}</div>`
      if (t === '') return ''
      return `<div class="text-[13px] text-zinc-600">${t}</div>`
    })
    .join('')
}

// 阶段图标状态
function PhaseBadge({ title, detail, state }: { title: string; detail?: string; state: 'done' | 'active' | 'pending' | 'failed' }) {
  const styles = {
    done: 'bg-emerald-100 text-emerald-700 border-emerald-300',
    active: 'bg-indigo-100 text-indigo-700 border-indigo-400 animate-pulse',
    pending: 'bg-zinc-100 text-zinc-400 border-zinc-200',
    failed: 'bg-red-100 text-red-600 border-red-300',
  }[state]
  const mark = { done: '✓', active: '●', pending: '○', failed: '✗' }[state]
  return (
    <div className={`flex flex-col items-center flex-1 min-w-0`}>
      <div className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium w-full ${styles}`}>
        <span>{mark}</span>
        <span className="truncate">{title}</span>
      </div>
      {detail && <div className="text-[11px] text-zinc-400 mt-0.5 text-center truncate w-full">{detail}</div>}
    </div>
  )
}

export default function WorkflowPanel() {
  const [workflows, setWorkflows] = useState<any[]>([])
  const [selected, setSelected] = useState<string>('')
  const [args, setArgs] = useState('')
  const [running, setRunning] = useState(false)
  const [runs, setRuns] = useState<any[]>([])
  const [activeTimeline, setActiveTimeline] = useState<any[]>([])
  const [result, setResult] = useState<string>('')
  const [wsConnected, setWsConnected] = useState(false)
  const wsRef = useRef<WebSocket | null>(null)

  const apiBase = getApiBase()

  // 加载工作流列表 + 历史
  const loadAll = useCallback(async () => {
    try {
      const wfRes = await fetch(`${apiBase}/workflows`, { credentials: 'include' })
      const wfData = await wfRes.json()
      if (wfData.workflows?.length) {
        setWorkflows(wfData.workflows)
        if (!selected) setSelected(wfData.workflows[0].name)
      }
    } catch (e) { console.error('[workflow] list err', e) }
    try {
      const runsRes = await fetch(`${apiBase}/workflows/runs`, { credentials: 'include' })
      const runsData = await runsRes.json()
      setRuns(runsData.runs || [])
    } catch (e) { /* 忽略 */ }
  }, [apiBase, selected])

  useEffect(() => { loadAll() }, [loadAll])

  // WebSocket 订阅 workflowProgress
  useEffect(() => {
    const wsUrl = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}${window.location.pathname.replace(/\/[^/]*$/, '')}/ws`
    const ws = new WebSocket(wsUrl)
    wsRef.current = ws
    ws.onopen = () => setWsConnected(true)
    ws.onclose = () => setWsConnected(false)
    ws.onerror = () => setWsConnected(false)
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data)
        if (msg.type === 'workflowProgress') {
          // 匹配当前 run（按 workflowName + 时间窗口），简单起见全部追加
          setActiveTimeline((prev) => [...prev, msg])
          if (msg.event === 'run_started') {
            setResult('')
          }
          if (msg.event === 'run_finished') {
            setRunning(false)
            // 刷新历史
            loadAll()
          }
        }
      } catch { /* 非 JSON 忽略 */ }
    }
    return () => { ws.close() }
  }, [apiBase, loadAll])

  // 启动工作流
  const startRun = async () => {
    if (!selected || running) return
    setRunning(true)
    setActiveTimeline([])
    setResult('')
    try {
      const res = await fetch(`${apiBase}/workflows/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: selected, args: args.trim() }),
      })
      const data = await res.json()
      if (data.runId) {
        setResult(data.result || '')
      }
      loadAll()
    } catch (e) {
      console.error('[workflow] run err', e)
      setRunning(false)
    }
  }

  // 当前 meta（用于阶段条）
  const currentMeta = workflows.find((w) => w.name === selected)

  // 由 timeline 推导阶段状态
  const phaseStates = (currentMeta?.phases || []).map((p: any) => {
    const started = activeTimeline.some((t) => t.event === 'phase_started' && t.phase === p.title)
    const finished = activeTimeline.some((t) => t.event === 'phase_finished' && t.phase === p.title)
    if (finished) return { ...p, state: 'done' }
    if (started) return { ...p, state: 'active' }
    return { ...p, state: 'pending' }
  })

  return (
    <div className="flex flex-col h-full bg-white">
      {/* 顶部：标题 + WS 状态 */}
      <div className="px-4 pt-3 pb-2 border-b border-zinc-100 flex items-center justify-between">
        <div>
          <h1 className="text-[14px] font-bold text-zinc-800">工作流执行</h1>
          <p className="text-[11px] text-zinc-400">WorkBuddy DSL runner 复刻 · 五阶段管线</p>
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-zinc-300'}`} />
          <span className="text-zinc-400">{wsConnected ? '实时推送已连接' : '未连接'}</span>
        </div>
      </div>

      {/* 控制区：选择工作流 + args + 运行 */}
      <div className="px-4 py-3 border-b border-zinc-100 flex gap-3 items-center">
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="h-8 px-2 rounded-md border border-zinc-200 text-[13px] text-zinc-700 bg-white"
        >
          {workflows.map((w) => (
            <option key={w.name} value={w.name}>{w.name}</option>
          ))}
        </select>
        <input
          value={args}
          onChange={(e) => setArgs(e.target.value)}
          placeholder="输入研究问题…"
          className="flex-1 h-8 px-2 rounded-md border border-zinc-200 text-[13px] text-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-300"
        />
        <button
          onClick={startRun}
          disabled={running || !selected}
          className="h-8 px-3 rounded-md bg-indigo-600 text-white text-[13px] font-medium hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {running ? '运行中…' : '启动工作流'}
        </button>
      </div>

      {/* 阶段进度状态机 */}
      {currentMeta?.phases?.length > 0 && (
        <div className="px-4 py-3 border-b border-zinc-100 flex gap-2">
          {phaseStates.map((p: any) => (
            <PhaseBadge key={p.title} title={p.title} detail={p.detail} state={p.state as any} />
          ))}
        </div>
      )}

      {/* 主体：实时日志 + 结果 */}
      <div className="flex-1 min-h-0 flex">
        {/* 实时 timeline */}
        <div className="w-72 flex-shrink-0 border-r border-zinc-100 flex flex-col">
          <div className="px-3 py-2 text-[11px] font-semibold text-zinc-400 border-b border-zinc-100">实时日志（workflowProgress）</div>
          <div className="flex-1 overflow-auto p-2 space-y-0.5">
            {activeTimeline.length === 0 && <div className="text-[11px] text-zinc-300 p-2">等待运行…</div>}
            {activeTimeline.map((t, i) => (
              <div key={i} className="flex items-start gap-1.5 text-[11px] font-mono leading-4">
                <span className={
                  t.event === 'run_started' ? 'text-indigo-600 font-bold' :
                  t.event === 'run_finished' ? 'text-emerald-600 font-bold' :
                  t.event === 'phase_started' ? 'text-amber-600' :
                  t.event === 'agent_call' ? 'text-zinc-400' : 'text-zinc-500'
                }>
                  {t.event === 'agent_call' ? '→' : t.event === 'log' ? '·' : t.event}
                </span>
                <span className="text-zinc-600 truncate">
                  {t.event === 'agent_call' ? `${t.label || ''}` : t.message || t.phase || ''}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* 结果 Markdown */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="px-3 py-2 text-[11px] font-semibold text-zinc-400 border-b border-zinc-100">运行结果</div>
          <div className="flex-1 overflow-auto p-4">
            {result ? (
              <div className="max-w-2xl" dangerouslySetInnerHTML={{ __html: renderMarkdown(result) }} />
            ) : (
              <div className="text-[11px] text-zinc-300">运行完成后在此显示报告…</div>
            )}
          </div>
        </div>
      </div>

      {/* 运行历史 */}
      <div className="border-t border-zinc-100 px-4 py-2">
        <div className="text-[11px] font-semibold text-zinc-400 mb-1">运行历史（{runs.length}）</div>
        <div className="flex gap-2 overflow-x-auto">
          {runs.slice(0, 8).map((r) => (
            <div key={r.runId} className="flex-shrink-0 px-2 py-1 rounded border border-zinc-200 text-[11px] text-zinc-500">
              <span className={r.status === 'finished' ? 'text-emerald-600' : r.status === 'failed' ? 'text-red-500' : 'text-amber-600'}>
                {r.status === 'finished' ? '✓' : r.status === 'failed' ? '✗' : '…'}
              </span> {r.workflowName} · {r.timelineCount}ev · {(r.durationMs || 0)}ms
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
