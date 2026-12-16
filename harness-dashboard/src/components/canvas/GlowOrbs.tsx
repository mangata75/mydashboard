import { motion } from 'framer-motion'

interface GlowOrb {
  id: number
  x: string
  y: string
  size: number
  color: string
  delay: number
  duration: number
}

const glowOrbs: GlowOrb[] = [
  { id: 1, x: '10%', y: '20%', size: 300, color: 'rgba(147, 51, 234, 0.4)', delay: 0, duration: 8 },
  { id: 2, x: '80%', y: '30%', size: 250, color: 'rgba(59, 130, 246, 0.4)', delay: 2, duration: 10 },
  { id: 3, x: '60%', y: '70%', size: 350, color: 'rgba(236, 72, 153, 0.35)', delay: 4, duration: 12 },
  { id: 4, x: '30%', y: '80%', size: 200, color: 'rgba(251, 191, 36, 0.3)', delay: 1, duration: 9 },
  { id: 5, x: '90%', y: '80%', size: 280, color: 'rgba(16, 185, 129, 0.3)', delay: 3, duration: 11 },
]

export default function GlowOrbs() {
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none" style={{ zIndex: 1 }}>
      {glowOrbs.map((orb) => (
        <motion.div
          key={orb.id}
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{
            opacity: [0.3, 0.6, 0.3],
            scale: [1, 1.2, 1],
            x: [0, 50, 0],
            y: [0, -30, 0],
          }}
          transition={{
            duration: orb.duration,
            delay: orb.delay,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="absolute rounded-full blur-3xl"
          style={{
            left: orb.x,
            top: orb.y,
            width: orb.size,
            height: orb.size,
            background: `radial-gradient(circle, ${orb.color} 0%, transparent 70%)`,
          }}
        />
      ))}
    </div>
  )
}