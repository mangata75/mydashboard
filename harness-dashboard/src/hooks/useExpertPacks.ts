/**
 * useExpertPacks — 拉取真实专家团包（/root/workbench/experts 下的 plugin.json）
 * 经 /api/workbench/experts 返回。替代旧硬编码虚拟专家（EXPERTS）。
 */

import { useEffect, useState } from 'react'
import { getApiBase } from '@/stores/chatStore'

export interface ExpertPackInfo {
  name: string
  version?: string
  expertType?: string
  entryAgent?: string
  displayName?: string
  description?: string
  members?: { id: string; displayName: string; role: string }[]
  orchestration?: { modes?: string[] }
  hasPlugin?: boolean
}

/** 拉取真实专家团包 */
export function useExpertPacks() {
  const [packs, setPacks] = useState<ExpertPackInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = async () => {
    setLoading(true)
    try {
      const res = await fetch(`${getApiBase()}/workbench/experts`, { credentials: 'include' })
      if (!res.ok) throw new Error(`API ${res.status}`)
      const data = await res.json()
      setPacks(data.experts || [])
      setError(null)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { reload() }, [])
  return { packs, loading, error, reload }
}

/**
 * 专家包展示名 + emoji + 默认编排模式。
 * 2026-09-08：模式完全由专家包 orchestration.modes 配置决定（声明顺序即默认优先级）；
 * 专家包未配置 modes 时走默认直连（single），不做 UI 人工选配。
 */
export function expertPackMeta(p: ExpertPackInfo): { name: string; emoji: string; defaultMode: string } {
  const name = p.displayName || p.name
  const emoji = p.expertType === 'team' ? '🛡️' : '🧪'
  const modes = p.orchestration?.modes || []
  const defaultMode = modes[0] || 'single'
  return { name, emoji, defaultMode }
}
