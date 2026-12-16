import { useState } from 'react'
import clsx from 'clsx'
import { ChevronDown, ChevronRight, Clock, CheckCircle, XCircle, MinusCircle } from 'lucide-react'
import type { Gate } from '../../types/harness'

interface GateCardProps {
  gate: Gate
}

const statusConfig: Record<Gate['status'], { bg: string; text: string; border: string; icon: React.ReactNode }> = {
  passed: {
    bg: 'bg-green-50 dark:bg-green-900/30',
    text: 'text-green-700 dark:text-green-300',
    border: 'border-green-200 dark:border-green-700',
    icon: <CheckCircle className="w-5 h-5" />,
  },
  failed: {
    bg: 'bg-red-50 dark:bg-red-900/30',
    text: 'text-red-700 dark:text-red-300',
    border: 'border-red-200 dark:border-red-700',
    icon: <XCircle className="w-5 h-5" />,
  },
  pending: {
    bg: 'bg-gray-50 dark:bg-slate-700/50',
    text: 'text-gray-600 dark:text-slate-400',
    border: 'border-gray-200 dark:border-slate-600',
    icon: <Clock className="w-5 h-5" />,
  },
  skipped: {
    bg: 'bg-gray-100 dark:bg-slate-800',
    text: 'text-gray-500 dark:text-slate-500',
    border: 'border-gray-200 dark:border-slate-700',
    icon: <MinusCircle className="w-5 h-5" />,
  },
}

const statusLabels: Record<Gate['status'], string> = {
  passed: '通过',
  failed: '失败',
  pending: '待检查',
  skipped: '已跳过',
}

function GateCard({ gate }: GateCardProps) {
  const [expanded, setExpanded] = useState(false)
  const config = statusConfig[gate.status]

  return (
    <div
      className={clsx(
        'rounded-lg border-2 overflow-hidden transition-all duration-200',
        config.bg,
        config.border
      )}
    >
      {/* Header */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full p-4 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className={clsx(config.text)}>{config.icon}</div>
          <div className="text-left">
            <h3 className="font-medium dark:text-white">{gate.name}</h3>
            <span className={clsx('text-xs', config.text)}>{gate.id}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {gate.required && (
            <span className="text-xs px-2 py-0.5 bg-orange-100 dark:bg-orange-900 text-orange-700 dark:text-orange-300 rounded">
              必需
            </span>
          )}
          <span className={clsx('text-xs font-medium px-2 py-1 rounded', config.text)}>
            {statusLabels[gate.status]}
          </span>
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-gray-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-gray-400" />
          )}
        </div>
      </button>

      {/* Expandable Content */}
      {expanded && (
        <div className="px-4 pb-4 border-t border-gray-200 dark:border-slate-600 pt-3">
          {gate.message && (
            <div className="mb-2">
              <span className="text-xs text-gray-500 dark:text-slate-400">消息：</span>
              <p className={clsx('text-sm mt-1', config.text)}>{gate.message}</p>
            </div>
          )}
          {gate.details && Object.keys(gate.details).length > 0 && (
            <div className="mt-2">
              <span className="text-xs text-gray-500 dark:text-slate-400">详情：</span>
              <div className="mt-1 text-xs font-mono bg-black/5 dark:bg-white/5 p-2 rounded overflow-x-auto">
                <pre className="dark:text-slate-300">{JSON.stringify(gate.details, null, 2)}</pre>
              </div>
            </div>
          )}
          {gate.checkedAt && (
            <div className="mt-2 text-xs text-gray-500 dark:text-slate-400">
              检查时间：{gate.checkedAt.toLocaleString('zh-CN')}
            </div>
          )}
          {!gate.message && !gate.details && !gate.checkedAt && (
            <p className="text-sm text-gray-400 dark:text-slate-500">暂无详细信息</p>
          )}
        </div>
      )}
    </div>
  )
}

export default GateCard
