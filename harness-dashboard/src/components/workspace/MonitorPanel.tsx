/**
 * MonitorPanel — 监控场景右侧面板（WorkBuddy 浅色风格）
 *
 * 展示：
 * - Gateway WebSocket 连接状态
 * - 系统信息概览（/api/system/info）
 * - 实时日志摘要（轮询读取 journalctl 最后 20 行）
 *
 * G2/G3: /api/system/info + /api/system/logs 由生产后端提供；
 * 批次 3：修复 fetch 路径（统一 getApiBase 带 hash 前缀）+ 暗色 → 浅色。
 */

import { useEffect, useState } from 'react'
import { Activity, Cpu, HardDrive, Server, RefreshCw, Loader2 } from 'lucide-react'

// 生产部署路径带 64 位 hash 前缀（认证），dev 模式无前缀
function getApiBase(): string {
  const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
  return match ? match[1] + '/api' : '/wb/api'
}

interface SystemInfo {
  uptime: string
  memory: string
  cpu: string
  gateway: 'connected' | 'disconnected' | 'connecting'
}

export default function MonitorPanel() {
  const [sysInfo, setSysInfo] = useState<SystemInfo>({
    uptime: '--',
    memory: '--',
    cpu: '--',
    gateway: 'connected',
  })
  const [logs, setLogs] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const apiBase = getApiBase()

  const fetchInfo = async () => {
    try {
      const res = await fetch(`${apiBase}/system/info`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setSysInfo(data)
        setError(null)
      } else {
        setError(`系统信息接口返回 ${res.status}`)
      }
    } catch {
      setError('无法连接系统信息接口')
    }
  }

  const fetchLogs = async () => {
    try {
      const res = await fetch(`${apiBase}/system/logs?lines=20`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setLogs(data.logs ?? [])
        setError(null)
      }
    } catch {
      // 日志接口失败不阻断展示
    }
  }

  useEffect(() => {
    fetchInfo()
    fetchLogs()
    const infoTimer = setInterval(fetchInfo, 30000)
    const logTimer = setInterval(fetchLogs, 5000)
    return () => {
      clearInterval(infoTimer)
      clearInterval(logTimer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase])

  const handleRefresh = async () => {
    setLoading(true)
    await Promise.all([fetchInfo(), fetchLogs()])
    setLoading(false)
  }

  const statCards = [
    { icon: Server, label: '运行时间', value: sysInfo.uptime },
    { icon: Cpu, label: 'CPU 负载', value: sysInfo.cpu },
    { icon: HardDrive, label: '内存使用', value: sysInfo.memory },
    {
      icon: Activity,
      label: 'Gateway',
      value: sysInfo.gateway === 'connected' ? '已连接' : sysInfo.gateway === 'connecting' ? '连接中' : '断开',
      highlight: sysInfo.gateway === 'connected',
    },
  ]

  return (
    <div className="h-full flex flex-col bg-[var(--ui-bg-muted)]">
      {/* 顶部栏 */}
      <div className="flex-shrink-0 h-12 flex items-center justify-between px-5 border-b border-[var(--ui-border-strong)] bg-white">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[var(--ui-text-strong)]" />
          <span className="text-[14px] font-medium text-[var(--ui-text-primary)]">系统监控</span>
        </div>
        <button
          onClick={handleRefresh}
          disabled={loading}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ui-bg-elevated)] text-[var(--ui-text-tertiary)] transition-colors disabled:opacity-50"
          title="刷新"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {/* 状态卡片 */}
        <div className="grid grid-cols-2 gap-3">
          {statCards.map((card, i) => {
            const Icon = card.icon
            return (
              <div key={i} className="bg-white rounded-xl border border-[var(--ui-border-strong)] p-4">
                <div className="flex items-center gap-2 mb-1.5">
                  <Icon className="w-3.5 h-3.5 text-[var(--ui-text-strong)]" />
                  <span className="text-[11px] text-[var(--ui-text-tertiary)]">{card.label}</span>
                </div>
                <span className={`text-[14px] font-mono ${card.highlight ? 'text-emerald-600' : 'text-[var(--ui-text-primary)]'}`}>
                  {card.value}
                </span>
              </div>
            )
          })}
        </div>

        {/* 错误提示 */}
        {error && (
          <div className="px-3 py-2 bg-amber-50 border border-amber-100 rounded-lg text-[13px] text-amber-600">
            {error}
          </div>
        )}

        {/* 日志区域 */}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="text-[13px] text-[var(--ui-text-body)]">实时日志</span>
            <span className="text-[11px] text-[var(--ui-text-quaternary)]">(5秒轮询 · journalctl)</span>
          </div>
          <div className="bg-white rounded-xl border border-[var(--ui-border-strong)] p-3 font-mono text-[11px] leading-relaxed max-h-64 overflow-y-auto">
            {logs.length > 0 ? (
              logs.map((line, i) => (
                <div key={i} className="text-[var(--ui-text-tertiary)] hover:text-[var(--ui-text-primary)] transition-colors break-all">
                  {line}
                </div>
              ))
            ) : (
              <div className="text-[var(--ui-text-quaternary)] text-center py-4">等待日志数据...</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
