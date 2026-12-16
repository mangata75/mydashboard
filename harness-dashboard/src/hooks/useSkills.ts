/**
 * useSkills - 实时技能列表 Hook
 *
 * 从后端 GET /api/skills 拉取（后端转发 Gateway skills.status，与 OpenClaw 同一数据源）
 * 提供：技能列表、加载状态、错误、强制刷新
 */

import { useCallback, useEffect, useState } from 'react'
import { getApiBase } from '@/stores/chatStore'

export interface SkillItem {
  skillKey: string
  name: string
  desc: string
  emoji: string
  source: string
  baseDir: string
  filePath: string
}

/** 单次发送最多注入的技能数（与后端 MAX_SKILLS_PER_SEND 保持一致） */
export const MAX_SKILLS_PER_SEND = 5

export function useSkills() {
  const [skills, setSkills] = useState<SkillItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [maxPerSend, setMaxPerSend] = useState(MAX_SKILLS_PER_SEND)

  const load = useCallback(async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const apiBase = getApiBase()
      const res = await fetch(`${apiBase}/skills${force ? '?force=1' : ''}`, { credentials: 'include' })
      if (!res.ok) throw new Error('加载技能列表失败')
      const data = await res.json()
      setSkills(data.skills || [])
      if (typeof data.maxPerSend === 'number' && data.maxPerSend > 0) {
        setMaxPerSend(data.maxPerSend)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  return {
    skills,
    loading,
    error,
    maxPerSend,
    reload: () => load(true),
  }
}
