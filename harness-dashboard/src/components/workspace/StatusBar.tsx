/**
 * StatusBar — 底部状态栏（浅色风格）
 */

import { useEffect, useState } from 'react'
import { useSceneStore, SCENES } from '@/stores/sceneStore'

declare const __BUILD_ID__: string
const BUILD_ID = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev'

const VP_INFO = typeof window !== 'undefined'
  ? `${window.innerWidth}×${window.innerHeight}@${window.devicePixelRatio}x`
  : ''

export default function StatusBar() {
  const currentScene = useSceneStore((s) => s.currentScene)
  const [time, setTime] = useState(new Date())
  const scene = SCENES.find((s) => s.id === currentScene)

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const fmt = (d: Date) =>
    d.toLocaleString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })

  return (
    <div className="h-8 flex-shrink-0 flex items-center justify-between px-5 bg-white border-t border-[var(--ui-border-strong)]">
      <div className="flex items-center gap-2">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
        </span>
        <span className="text-[13px] text-emerald-600">已连接</span>
      </div>

      <span className="text-[13px] text-[var(--ui-text-tertiary)]">
        {scene?.label ?? '对话'} · {scene?.description ?? ''}
      </span>

      <span className="text-[13px] text-[var(--ui-text-tertiary)] font-mono" title={`构建: ${BUILD_ID}`}>{fmt(time)}</span>
      <span className="text-[11px] text-[var(--ui-text-quaternary)] font-mono hidden md:inline">{VP_INFO} · build {BUILD_ID.slice(11)}</span>
    </div>
  )
}