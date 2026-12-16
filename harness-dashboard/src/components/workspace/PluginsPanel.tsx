/**
 * PluginsPanel — 插件管理页（前后端打通）
 *
 * 只列三项：名称（含版本）/ 描述 / 开关
 * 后端：src/server/pluginStore.mjs
 *   GET    /api/plugins              列表
 *   POST   /api/plugins/:id/toggle   开=拉起服务，关=停服务
 */
import { useCallback, useEffect, useState } from 'react'
import { Puzzle, Loader2 } from 'lucide-react'

interface Plugin {
  id: string
  name: string
  description: string
  enabled: boolean
  installed: boolean
  version: string | null
  running: boolean
  canUninstall: boolean
}

export default function PluginsPanel() {
  const [plugins, setPlugins] = useState<Plugin[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    try {
      const r = await fetch('/wb/api/plugins')
      const j = await r.json()
      setPlugins(j.plugins || [])
    } catch {
      setPlugins([])
    }
  }, [])

  useEffect(() => { load() }, [load])

  const toggle = async (p: Plugin) => {
    setBusy(p.id); setMsg('')
    try {
      const r = await fetch(`/wb/api/plugins/${p.id}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !p.enabled }),
      })
      const j = await r.json()
      if (!j.ok) setMsg(j.error || '操作失败')
      // 开启后服务要 3-10s 才就绪：轮询到 running 再落定，避免"点了没反应"的错觉
      for (let i = 0; i < 15; i++) {
        const cur = await fetch('/wb/api/plugins').then(x => x.json()).catch(() => null)
        const row = cur?.plugins?.find((x: { id: string }) => x.id === p.id)
        if (!j.enabled || row?.running) break
        await new Promise(r => setTimeout(r, 700))
      }
      await load()
      window.dispatchEvent(new CustomEvent('pet-config-changed', { detail: { enabled: !!j.enabled } }))
    } finally { setBusy(null) }
  }

  return (
    <div className="h-full overflow-y-auto bg-[var(--ui-canvas)]">
      <div className="px-6 md:px-10 py-8 w-full max-w-[880px]">
        <div className="flex items-center gap-2 mb-2">
          <Puzzle className="w-5 h-5 text-[var(--ui-text-secondary)]" />
          <h1 className="text-[24px] font-semibold text-[var(--ui-text-primary)]">插件</h1>
        </div>
        <p className="text-[14px] text-[var(--ui-text-tertiary)] mb-8">
          开关即时生效：关闭会真正停止插件服务，再次开启会自动拉起。
        </p>

        {plugins === null ? (
          <p className="text-[13px] text-[var(--ui-text-tertiary)] flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> 读取插件列表…
          </p>
        ) : plugins.length === 0 ? (
          <p className="text-[13px] text-[var(--ui-text-tertiary)]">暂无插件</p>
        ) : (
          <div className="bg-white rounded-xl border border-[var(--ui-border)] divide-y divide-[var(--ui-border)]">
            {plugins.map(p => (
              <div key={p.id} className="flex items-start gap-4 p-5">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[14px] font-semibold text-[var(--ui-text-primary)]">{p.name}</span>
                    {p.version && (
                      <span className="text-[11px] font-mono text-[var(--ui-text-quaternary)]">v{p.version}</span>
                    )}
                    {!p.installed && (
                      <span className="text-[11px] px-1.5 py-0.5 rounded border border-[var(--ui-border)] text-[var(--ui-text-quaternary)]">
                        未安装
                      </span>
                    )}
                    {p.installed && (
                      <span className={`text-[11px] ${p.running ? 'text-[var(--ui-text-tertiary)]' : 'text-[var(--ui-text-quaternary)]'}`}>
                        {busy === p.id && !p.running ? '启动中…' : p.running ? '运行中' : '已停止'}
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-[var(--ui-text-tertiary)] mt-1 leading-relaxed">{p.description}</p>
                </div>

                {/* 开关 */}
                <button
                  onClick={() => toggle(p)}
                  disabled={!p.installed || busy === p.id}
                  className={`w-11 h-6 rounded-full transition-colors relative flex-shrink-0 mt-1 ${
                    p.enabled ? 'bg-[var(--ui-text-primary)]' : 'bg-[var(--ui-border-heavy)]'
                  } ${!p.installed ? 'opacity-40 cursor-not-allowed' : ''}`}
                  aria-label={`切换 ${p.name}`}
                >
                  <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${p.enabled ? 'left-[22px]' : 'left-0.5'}`} />
                </button>

              </div>
            ))}
          </div>
        )}

        {msg && <p className="mt-4 text-[12px] text-[var(--ui-text-secondary)]">{msg}</p>}

      </div>
    </div>
  )
}
