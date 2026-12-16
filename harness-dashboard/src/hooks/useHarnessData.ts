import { useState, useEffect, useCallback } from 'react'
import type { HarnessState, Task, Stage } from '../types/harness'

interface UseHarnessDataResult {
  state: HarnessState | null
  loading: boolean
  error: Error | null
  refetch: () => Promise<void>
}

/** 从 Mock 数据加载 Harness 状态 */
export function useHarnessData(): UseHarnessDataResult {
  const [state, setState] = useState<HarnessState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  const fetchData = useCallback(async () => {
    try {
      setLoading(true)
      
      // 动态导入 Mock 数据
      const { mockHarnessState } = await import('../../public/mock-data/state')
      
      // 转换日期字符串为 Date 对象
      const parsedState: HarnessState = {
        ...mockHarnessState,
        project: {
          ...mockHarnessState.project,
          createdAt: new Date(mockHarnessState.project.createdAt),
        },
        stages: mockHarnessState.stages.map((stage) => ({
          ...stage,
          startedAt: stage.startedAt ? new Date(stage.startedAt) : undefined,
          completedAt: stage.completedAt ? new Date(stage.completedAt) : undefined,
        })),
        tasks: mockHarnessState.tasks.map((task) => ({
          ...task,
          startedAt: task.startedAt ? new Date(task.startedAt) : undefined,
          completedAt: task.completedAt ? new Date(task.completedAt) : undefined,
        })),
        lastUpdated: new Date(mockHarnessState.lastUpdated),
      }
      
      setState(parsedState)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to load harness data'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  return {
    state,
    loading,
    error,
    refetch: fetchData,
  }
}

/** 计算 Wave 进度 */
export function useWaveProgress(tasks: Task[]): Record<number, { total: number; completed: number }> {
  const result: Record<number, { total: number; completed: number }> = {}
  
  for (const task of tasks) {
    if (!result[task.wave]) {
      result[task.wave] = { total: 0, completed: 0 }
    }
    result[task.wave].total++
    if (task.status === 'completed') {
      result[task.wave].completed++
    }
  }
  
  return result
}

/** 获取当前阶段 */
export function useCurrentStage(stages: Stage[]): Stage | undefined {
  return stages.find((s) => s.status === 'active')
}

/** 按状态筛选任务 */
export function useFilteredTasks(
  tasks: Task[],
  filter?: { status?: string[]; wave?: number[] }
): Task[] {
  return tasks.filter((task) => {
    if (filter?.status && !filter.status.includes(task.status)) return false
    if (filter?.wave && !filter.wave.includes(task.wave)) return false
    return true
  })
}
