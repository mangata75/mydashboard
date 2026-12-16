import { useMemo } from 'react'
import clsx from 'clsx'
import type { Task, TaskStatus, TaskFilter } from '../../types/harness'

interface TaskListProps {
  tasks: Task[]
  filter?: TaskFilter
}

const statusConfig: Record<TaskStatus, { color: string; label: string; bg: string }> = {
  pending: { color: 'text-gray-500', label: '待开始', bg: 'bg-gray-100 dark:bg-slate-700' },
  in_progress: { color: 'text-yellow-600', label: '进行中', bg: 'bg-yellow-100 dark:bg-yellow-900/50' },
  completed: { color: 'text-green-600', label: '已完成', bg: 'bg-green-100 dark:bg-green-900/30' },
  blocked: { color: 'text-red-600', label: '阻塞', bg: 'bg-red-100 dark:bg-red-900/30' },
}

function TaskList({ tasks, filter }: TaskListProps) {
  const stats = useMemo(() => {
    const total = tasks.length
    const completed = tasks.filter((t) => t.status === 'completed').length
    const inProgress = tasks.filter((t) => t.status === 'in_progress').length
    const blocked = tasks.filter((t) => t.status === 'blocked').length
    return {
      total,
      completed,
      inProgress,
      blocked,
      pending: total - completed - inProgress - blocked,
      progress: total > 0 ? Math.round((completed / total) * 100) : 0,
    }
  }, [tasks])

  // 按状态分组并应用筛选
  const groupedTasks = useMemo(() => {
    let filtered = tasks
    if (filter?.status) {
      filtered = filtered.filter((t) => filter.status!.includes(t.status))
    }
    if (filter?.wave) {
      filtered = filtered.filter((t) => filter.wave!.includes(t.wave))
    }
    return {
      inProgress: filtered.filter((t) => t.status === 'in_progress'),
      blocked: filtered.filter((t) => t.status === 'blocked'),
      pending: filtered.filter((t) => t.status === 'pending'),
      completed: filtered.filter((t) => t.status === 'completed'),
    }
  }, [tasks, filter])

  return (
    <div className="space-y-4">
      {/* Stats Overview */}
      <div className="grid grid-cols-4 gap-2 mb-4">
        <StatBadge value={stats.inProgress} label="进行中" color="text-yellow-600" />
        <StatBadge value={stats.completed} label="已完成" color="text-green-600" />
        <StatBadge value={stats.blocked} label="阻塞" color="text-red-600" />
        <StatBadge value={stats.pending} label="待开始" color="text-gray-500" />
      </div>

      {/* Progress Bar */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-1">
          <span className="text-sm text-gray-600 dark:text-slate-400">整体进度</span>
          <span className="text-sm font-bold dark:text-white">{stats.progress}%</span>
        </div>
        <div className="w-full h-3 bg-gray-200 dark:bg-slate-700 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-green-400 to-green-600 rounded-full transition-all duration-500"
            style={{ width: `${stats.progress}%` }}
          />
        </div>
      </div>

      {/* Task Groups */}
      {groupedTasks.blocked.length > 0 && (
        <TaskGroup
          title="阻塞任务"
          tasks={groupedTasks.blocked}
          color="text-red-600"
          defaultExpanded
        />
      )}

      {groupedTasks.inProgress.length > 0 && (
        <TaskGroup
          title="进行中"
          tasks={groupedTasks.inProgress}
          color="text-yellow-600"
          defaultExpanded
        />
      )}

      {groupedTasks.pending.length > 0 && (
        <TaskGroup
          title="待开始"
          tasks={groupedTasks.pending}
          color="text-gray-500"
          defaultExpanded={groupedTasks.inProgress.length === 0}
        />
      )}

      {groupedTasks.completed.length > 0 && (
        <TaskGroup
          title="已完成"
          tasks={groupedTasks.completed}
          color="text-green-600"
          defaultExpanded={false}
        />
      )}
    </div>
  )
}

function StatBadge({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <div className="text-center py-2 rounded bg-gray-50 dark:bg-slate-700">
      <div className={clsx('text-xl font-bold', color)}>{value}</div>
      <div className="text-xs text-gray-500 dark:text-slate-400">{label}</div>
    </div>
  )
}

function TaskGroup({
  title,
  tasks,
  color,
  defaultExpanded,
}: {
  title: string
  tasks: Task[]
  color: string
  defaultExpanded: boolean
}) {
  return (
    <div>
      <h4 className={clsx('text-sm font-medium mb-2', color)}>
        {title} ({tasks.length})
      </h4>
      <div className="space-y-2">
        {tasks.slice(0, defaultExpanded ? 10 : 3).map((task) => (
          <TaskItem key={task.id} task={task} />
        ))}
        {tasks.length > (defaultExpanded ? 10 : 3) && (
          <p className="text-xs text-gray-400 pl-2">
            还有 {tasks.length - (defaultExpanded ? 10 : 3)} 个任务...
          </p>
        )}
      </div>
    </div>
  )
}

function TaskItem({ task }: { task: Task }) {
  const config = statusConfig[task.status]

  return (
    <div
      className={clsx(
        'px-3 py-2 rounded border border-gray-200 dark:border-slate-600',
        config.bg
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-gray-500 dark:text-slate-400">
              {task.id}
            </span>
            <span
              className={clsx(
                'text-xs px-1.5 py-0.5 rounded',
                task.priority === 'P0' && 'bg-red-100 dark:bg-red-900 text-red-700 dark:text-red-300',
                task.priority === 'P1' && 'bg-orange-100 dark:bg-orange-900 text-orange-700 dark:text-orange-300',
                task.priority === 'P2' && 'bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-400'
              )}
            >
              {task.priority}
            </span>
          </div>
          <p className="text-sm dark:text-white truncate mt-0.5">{task.title}</p>
        </div>
        <span className={clsx('text-xs whitespace-nowrap', config.color)}>
          {config.label}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-3 text-xs text-gray-500 dark:text-slate-400">
        <span>Wave {task.wave}</span>
        {task.estimate && <span>~{task.estimate}h</span>}
        {task.dependencies.length > 0 && (
          <span>依赖: {task.dependencies.length}</span>
        )}
      </div>
    </div>
  )
}

export default TaskList
