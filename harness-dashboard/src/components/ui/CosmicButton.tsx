import { useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'

interface Ripple {
  id: number
  x: number
  y: number
  radius: number
  opacity: number
}

interface CosmicButtonProps {
  children: React.ReactNode
  onClick?: () => void
  variant?: 'primary' | 'secondary'
  className?: string
}

export default function CosmicButton({
  children,
  onClick,
  variant = 'primary',
  className,
}: CosmicButtonProps) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [ripples, setRipples] = useState<Ripple[]>([])

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return

    const ripple: Ripple = {
      id: Date.now(),
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      radius: 0,
      opacity: 0.5,
    }

    setRipples([...ripples, ripple])

    // 清除涟漪
    setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== ripple.id))
    }, 600)

    onClick?.()
  }

  const baseStyles = cn(
    'relative overflow-hidden px-6 py-3 rounded-xl',
    'font-semibold text-[14px]',
    'transition-all duration-300',
    'group'
  )

  const variantStyles = {
    primary: cn(
      'bg-gradient-to-r from-blue-500 to-purple-600',
      'hover:from-blue-600 hover:to-purple-700',
      'text-white',
      'shadow-lg shadow-blue-500/30',
      'hover:shadow-xl hover:shadow-purple-500/40'
    ),
    secondary: cn(
      'bg-white/10 border border-white/20',
      'hover:bg-white/20 hover:border-white/30',
      'text-white'
    ),
  }

  return (
    <motion.button
      ref={buttonRef}
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
      onClick={handleClick}
      className={cn(baseStyles, variantStyles[variant], className)}
    >
      {/* 涟漪效果 */}
      {ripples.map((ripple) => (
        <motion.div
          key={ripple.id}
          initial={{ scale: 0, opacity: 0.5 }}
          animate={{ scale: 4, opacity: 0 }}
          transition={{ duration: 0.6 }}
          className="absolute bg-white/30 rounded-full pointer-events-none"
          style={{
            left: ripple.x - 10,
            top: ripple.y - 10,
            width: 20,
            height: 20,
          }}
        />
      ))}

      {/* 光效 */}
      <motion.div
        initial={{ opacity: 0 }}
        whileHover={{ opacity: 1 }}
        className={cn(
          'absolute inset-0 bg-gradient-to-r',
          'from-blue-400/20 via-purple-400/20 to-pink-400/20',
          'pointer-events-none'
        )}
      />

      <span className="relative z-10">{children}</span>
    </motion.button>
  )
}