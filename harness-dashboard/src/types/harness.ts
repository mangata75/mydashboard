/** 阶段类型 */
export type StageType = 'plan' | 'execute' | 'verify' | 'ship'

/** 阶段状态 */
export type StageStatus = 'pending' | 'active' | 'completed' | 'blocked'

/** Gate 检查状态 */
export type GateStatus = 'passed' | 'failed' | 'pending' | 'skipped'

/** 任务状态 */
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'blocked'

/** 任务优先级 */
export type TaskPriority = 'P0' | 'P1' | 'P2'

/** Gate 检查 */
export interface Gate {
  id: string
  name: string
  status: GateStatus
  required: boolean
  message?: string
  details?: Record<string, unknown>
  checkedAt?: Date
}

/** 阶段 */
export interface Stage {
  type: StageType
  status: StageStatus
  gates: Gate[]
  startedAt?: Date
  completedAt?: Date
}

/** 任务 */
export interface Task {
  id: string
  title: string
  description?: string
  wave: number
  status: TaskStatus
  priority: TaskPriority
  assignee?: string
  estimate?: number // 小时
  dependencies: string[]
  startedAt?: Date
  completedAt?: Date
}

/** 项目信息 */
export interface ProjectInfo {
  name: string
  type: 'webapp' | 'cli' | 'library' | 'api'
  directory: string
  createdAt: Date
}

/** Harness 整体状态 */
export interface HarnessState {
  project: ProjectInfo
  stages: Stage[]
  currentStage: StageType
  tasks: Task[]
  lastUpdated: Date
}

/** 任务筛选条件 */
export interface TaskFilter {
  status?: TaskStatus[]
  wave?: number[]
  assignee?: string[]
}

/** Wave 信息 */
export interface WaveInfo {
  wave: number
  tasks: Task[]
  status: 'pending' | 'in_progress' | 'completed'
  progress: number // 0-100
}
