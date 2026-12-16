import { motion } from 'framer-motion'
import { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface FeatureCardProps {
  icon: LucideIcon
  title: string
  description: string
  delay?: number
  className?: string
}

function FeatureCard({ icon: Icon, title, description, delay = 0, className }: FeatureCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.5,
        delay,
        ease: [0.25, 0.46, 0.45, 0.94],
      }}
      whileHover={{
        scale: 1.05,
        y: -5,
        transition: { duration: 0.2 },
      }}
      className={cn(
        'group relative overflow-hidden rounded-2xl p-6',
        'bg-white/5 dark:bg-slate-800/30',
        'backdrop-blur-lg',
        'border border-white/10 dark:border-slate-700/30',
        'cursor-pointer',
        className
      )}
    >
      {/* 悬停光效 */}
      <motion.div
        initial={{ opacity: 0 }}
        whileHover={{ opacity: 1 }}
        className="absolute inset-0 bg-gradient-to-br from-blue-500/20 via-purple-500/10 to-pink-500/20"
      />

      {/* 图标 */}
      <motion.div
        whileHover={{ scale: 1.1, rotate: 5 }}
        className={cn(
          'w-14 h-14 rounded-xl mb-4',
          'bg-gradient-to-br from-blue-500 to-purple-600',
          'flex items-center justify-center',
          'shadow-lg shadow-blue-500/30',
          'group-hover:shadow-xl group-hover:shadow-purple-500/40',
          'transition-shadow duration-300'
        )}
      >
        <Icon className="w-7 h-7 text-white" />
      </motion.div>

      {/* 文字 */}
      <h3 className="text-xl font-bold text-white mb-2 group-hover:text-blue-300 transition-colors">
        {title}
      </h3>
      <p className="text-slate-400 text-sm leading-relaxed group-hover:text-slate-300 transition-colors">
        {description}
      </p>

      {/* 底部装饰线 */}
      <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-500 via-purple-500 to-pink-500 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
    </motion.div>
  )
}

export default FeatureCard
