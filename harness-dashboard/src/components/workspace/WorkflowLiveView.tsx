/**
 * WorkflowLiveView — 对话内嵌工作流实时展示（复刻 WorkBuddy workflowProgress 流式模式）
 *
 * 功能：
 * - 订阅 /ws workflowProgress 事件（流式）
 * - 五阶段进度状态机（Scope→Search→Fetch→Verify→Synthesize）
 * - 实时日志流（agent_call / log）
 * - run_finished 后 fetch 运行详情 → 结果 Markdown 报告卡片
 * - 仅展示最近一次工作流运行（新运行覆盖旧的）
 */

import { useEffect, useRef, useState } from 'react'

// API base path（含 token hash）
function getApiBase(): string {
  const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
  return match ? match[1] + '/api' : '/wb/api'
}

function renderMd(md: string): string {
  if (!md) return ''
  return md
    .split('\n')
    .map((line) => {
      const t = line.trim()
      if (t.startsWith('### ')) return `<h4 class="text-[13px] font-semibold text-zinc-800 mt-2 mb-0.5">${t.slice(4)}</h4>`
      if (t.startsWith('## ')) return `<h3 class="text-[14px] font-semibold text-zinc-800 mt-3 mb-1">${t.slice(3)}</h3>`
      if (t.startsWith('# ')) return `<h2 class="text-[16px] font-bold text-zinc-800 mt-3 mb-1">${t.slice(2)}</h2>`
      if (t.startsWith('- ')) return `<div class="text-[11px] text-zinc-600 ml-3">• ${t.slice(2)}</div>`
      if (t.startsWith('---')) return `<hr class="my-2 border-zinc-200">`
      if (t.startsWith('**')) return `<div class="text-[11px] font-semibold text-zinc-700 mt-1">${t.replace(/\*\*/g, '')}</div>`
      if (t === '') return ''
      return `<div class="text-[11px] text-zinc-600">${t}</div>`
    })
    .join('')
}

interface WfRun {
  wfRunId: string
  name: string
  phases: string[]
  timeline: any[]
  status: 'running' | 'finished' | 'failed'
  result: string
}

const DEFAULT_PHASES = ['Scope', 'Search', 'Fetch', 'Verify', 'Synthesize']

export default function WorkflowLiveView() {
  const [run, setRun] = useState<WfRun | null>(null)
  const [wsConnected, setWsConnected] = useState(false)
  const fetchRef = useRef<Record<string, boolean>>({})

  useEffect(() => {
    const wsUrl = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}${window.location.pathname.replace(/\/[^/]*$/, '')}/ws`
    const ws = new WebSocket(wsUrl)
    ws.onopen = () => setWsConnected(true)
    ws.onclose = () => setWsConnected(false)
    ws.onerror = () => setWsConnected(false)
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data)
        if (msg.type !== 'workflowProgress') return
        const wfRunId = msg.wfRunId || msg.runId
        if (!wfRunId) return

        if (msg.event === 'run_started') {
          setRun({
            wfRunId,
            name: msg.workflowName || 'deep-research',
            phases: msg.phases || DEFAULT_PHASES,
            timeline: [msg],
            status: 'running',
            result: '',
          })
          return
        }

        setRun((prev) => {
          if (!prev || prev.wfRunId !== wfRunId) return prev
          const timeline = [...prev.timeline, msg]
          const next = { ...prev, timeline }
          if (msg.event === 'run_finished') {
            next.status = 'finished'
          }
          if (msg.event === 'run_failed') {
            next.status = 'failed'
          }
          return next
        })

        // run_finished → fetch 结果
        if (msg.event === 'run_finished' && !fetchRef.current[wfRunId]) {
          fetchRef.current[wfRunId] = true
          const apiBase = getApiBase()
          fetch(`${apiBase}/workflows/runs/${encodeURIComponent(wfRunId)}`, { credentials: 'include' })
            .then((r) => r.json())
            .then((d) => {
              const detail = d.run
              if (detail?.result) {
                setRun((prev) => (prev && prev.wfRunId === wfRunId ? { ...prev, result: detail.result } : prev))
              }
            })
            .catch(() => {})
        }
      } catch { /* 非 JSON 忽略 */ }
    }
    return () => { ws.close() }
  }, [])

  if (!run) return null

  // 阶段状态推导
  const phaseStates = run.phases.map((p) => {
    const started = run.timeline.some((t) => t.event === 'phase_started' && t.phase === p)
    const finished = run.timeline.some((t) => t.event === 'phase_finished' && t.phase === p)
    if (finished) return { name: p, state: 'done' }
    if (started) return { name: p, state: 'active' }
    return { name: p, state: 'pending' }
  })

  const statusColor = run.status === 'running' ? 'text-indigo-600' : run.status === 'failed' ? 'text-red-500' : 'text-emerald-600'
  const statusText = run.status === 'running' ? '运行中' : run.status === 'failed' ? '失败' : '已完成'

  return (
    <div className="mx-4 my-2 rounded-lg border border-indigo-100 bg-indigo-50/40 overflow-hidden">
      {/* 头部 */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-indigo-50 border-b border-indigo-100">
        <div className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${run.status === 'running' ? 'bg-indigo-500 animate-pulse' : run.status === 'failed' ? 'bg-red-500' : 'bg-emerald-500'}`} />
          <span className="text-[11px] font-semibold text-zinc-700">工作流 · {run.name}</span>
        </div>
        <span className={`text-[11px] font-medium ${statusColor}`}>{statusText}{wsConnected ? '' : ' · 离线'}</span>
      </div>

      {/* 五阶段进度条 */}
      <div className="px-3 py-2 flex gap-1.5">
        {phaseStates.map((p) => (
          <div key={p.name} className={`flex-1 px-1.5 py-0.5 rounded text-center text-[11px] font-medium border ${
            p.state === 'done' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' :
            p.state === 'active' ? 'bg-indigo-100 text-indigo-700 border-indigo-300 animate-pulse' :
            'bg-white text-zinc-300 border-zinc-100'
          }`}>
            {p.state === 'done' ? '✓' : p.state === 'active' ? '●' : '○'} {p.name}
          </div>
        ))}
      </div>

      {/* 实时日志流 */}
      {run.timeline.filter((t) => t.event === 'log' || t.event === 'agent_call').length > 0 && (
        <div className="px-3 pb-1.5 max-h-24 overflow-y-auto space-y-0.5">
          {run.timeline
            .filter((t) => t.event === 'log' || t.event === 'agent_call')
            .slice(-12)
            .map((t, i) => (
              <div key={i} className="flex items-start gap-1 text-[11px] font-mono text-zinc-500 leading-4">
                <span className="text-zinc-400 flex-shrink-0">{t.event === 'agent_call' ? '→' : '·'}</span>
                <span className="truncate">{t.message || t.label || t.phase || ''}</span>
              </div>
            ))}
        </div>
      )}

      {/* 结果报告 */}
      {run.result && (
        <div className="px-3 py-2 border-t border-indigo-100 bg-white max-h-72 overflow-y-auto">
          <div className="text-[11px] font-semibold text-zinc-400 mb-1">📄 研究报告</div>
          <div className="markdown-body text-[11px]" dangerouslySetInnerHTML={{ __html: renderMd(run.result) }} />
        </div>
      )}

      {/* 失败信息 */}
      {run.status === 'failed' && (
        <div className="px-3 py-1.5 text-[11px] text-red-500">运行失败，请查看工作流面板日志</div>
      )}
    </div>
  )
}
