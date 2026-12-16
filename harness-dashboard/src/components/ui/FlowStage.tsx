import { motion } from 'framer-motion'
import { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface FlowStageProps {
  icon: LucideIcon
  title: string
  description: string
  progress?: number
  status: 'pending' | 'in_progress' | 'completed'
  color: string
  onHover?: () => void
  onLeave?: () => void
}

const stageColors = {
  blue: 'from-blue-500 to-blue-600',
  green: 'from-green-500 to-emerald-600',
  yellow: 'from-yellow-500 to-orange-600',
  purple: 'from-purple-500 to-pink-600',
}

export default function FlowStage({
  icon: Icon,
  title,
  description,
  progress = 0,
  status,
  color,
  onHover,
  onLeave,
}: FlowStageProps) {
  const statusIndicator = {
    pending: 'bg-slate-500',
    in_progress: 'bg-blue-500 animate-pulse',
    completed: 'bg-green-500',
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{
        scale: 1.05,
        boxShadow: '0 0 40px rgba(147, 197, 253, 0.4)',
        transition: { duration: 0.2 },
      }}
      onHoverStart={onHover}
      onHoverEnd={onLeave}
      className={cn(
        'group relative overflow-hidden rounded-2xl p-6',
        'bg-white/5 dark:bg-slate-800/30',
        'backdrop-blur-xl',
        'border border-white/10 dark:border-slate-700/30',
        'cursor-pointer',
        'transition-shadow duration-300'
      )}
    >
      {/* 背景光效 */}
      <motion.div
        initial={{ opacity: 0 }}
        whileHover={{ opacity: 0.3 }}
        className={cn(
          'absolute inset-0 bg-gradient-to-br',
          stageColors[color as keyof typeof stageColors]
        )}
      />

      {/* 顶部状态指示 */}
      <div className="absolute top-3 right-3">
        <div className={cn('w-2 h-2 rounded-full', statusIndicator[status])} />
      </div>

      {/* 图标 */}
      <motion.div
        whileHover={{ scale: 1.1, rotate: 5 }}
        className={cn(
          'w-12 h-12 rounded-xl mb-4',
          'bg-gradient-to-br',
          stageColors[color as keyof typeof stageColors],
          'flex items-center justify-center',
          'shadow-lg',
          'group-hover:shadow-xl group-hover:shadow-purple-500/30'
        )}
      >
        <Icon className="w-6 h-6 text-white" />
      </motion.div>

      {/* 文字 */}
      <h3 className="text-[16px] font-bold text-white mb-1 group-hover:text-blue-300 transition-colors">
        {title}
      </h3>
      <p className="text-[14px] text-slate-400 mb-4 group-hover:text-slate-300 transition-colors">
        {description}
      </p>

      {/* 进度条 */}
      {status !== 'pending' && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[13px] text-slate-500">
            <span>Progress</span>
            <span className="text-white font-semibold">{progress}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-700/50 overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${progress}%` }}
              transition={{ duration: 0.5 }}
              className={cn(
                'h-full rounded-full bg-gradient-to-r',
                stageColors[color as keyof typeof stageColors]
              )}
            />
          </div>
        </div>
      )}

      {/* 底部装饰线 */}
      <div className={cn(
        'absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r',
        stageColors[color as keyof typeof stageColors],
        'opacity-0 group-hover:opacity-100 transition-opacity'
      )} />
    </motion.div>
  )
}