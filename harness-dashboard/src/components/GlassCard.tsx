import { motion } from 'framer-motion'
import { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface GlassCardProps {
  children: ReactNode
  className?: string
  delay?: number
}

function GlassCard({ children, className, delay = 0 }: GlassCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.6,
        delay,
        ease: [0.25, 0.46, 0.45, 0.94],
      }}
      whileHover={{
        scale: 1.02,
        transition: { duration: 0.2 },
      }}
      className={cn(
        'relative overflow-hidden rounded-3xl',
        'bg-white/10 dark:bg-slate-900/30',
        'backdrop-blur-xl backdrop-saturate-150',
        'border border-white/20 dark:border-slate-700/30',
        'shadow-2xl shadow-blue-500/10',
        'p-8',
        className
      )}
    >
      {/* 内部光晕 */}
      <div className="absolute inset-0 bg-gradient-to-br from-blue-500/5 via-transparent to-purple-500/5 pointer-events-none" />
      
      {/* 边框光效 */}
      <div className="absolute inset-0 rounded-3xl border border-white/10 dark:border-white/5 pointer-events-none" />
      
      <div className="relative z-10">{children}</div>
    </motion.div>
  )
}

export default GlassCard
