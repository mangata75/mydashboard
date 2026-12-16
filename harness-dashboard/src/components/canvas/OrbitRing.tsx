import { useEffect, useRef, useCallback } from 'react'
import type { OrbitRing, OrbitParticle } from '@/types/cosmic'

interface OrbitRingProps {
  centerX?: number
  centerY?: number
  radiusX?: number
  radiusY?: number
  particleCount?: number
  color?: string
  targetId?: string
  isHovered?: boolean
}

export default function OrbitRing({
  centerX = window.innerWidth / 2,
  centerY = window.innerHeight / 2,
  radiusX = 200,
  radiusY = 80,
  particleCount = 12,
  color = '#94b8ff',
  isHovered = false,
}: OrbitRingProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const particlesRef = useRef<OrbitParticle[]>([])
  const animationRef = useRef<number>(0)

  // 初始化粒子
  const initParticles = useCallback(() => {
    const particles: OrbitParticle[] = []
    for (let i = 0; i < particleCount; i++) {
      particles.push({
        id: i,
        angle: (Math.PI * 2 / particleCount) * i,
        speed: 0.02 + Math.random() * 0.01,
        size: 2 + Math.random() * 2,
        opacity: 0.5 + Math.random() * 0.5,
        color,
      })
    }
    particlesRef.current = particles
  }, [particleCount, color])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const handleResize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      initParticles()
    }

    handleResize()
    window.addEventListener('resize', handleResize)

    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      // 绘制轨道环
      ctx.beginPath()
      ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.15)'
      ctx.lineWidth = 1
      ctx.stroke()

      // 更新和绘制粒子
      const speedMultiplier = isHovered ? 3 : 1
      
      particlesRef.current.forEach((particle) => {
        particle.angle += particle.speed * speedMultiplier

        const px = centerX + radiusX * Math.cos(particle.angle)
        const py = centerY + radiusY * Math.sin(particle.angle)

        // 绘制粒子光晕
        const glowGradient = ctx.createRadialGradient(px, py, 0, px, py, particle.size * 3)
        glowGradient.addColorStop(0, particle.color)
        glowGradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
        ctx.beginPath()
        ctx.arc(px, py, particle.size * 3, 0, Math.PI * 2)
        ctx.fillStyle = glowGradient
        ctx.globalAlpha = particle.opacity * (isHovered ? 1 : 0.6)
        ctx.fill()
        ctx.globalAlpha = 1

        // 绘制粒子核心
        ctx.beginPath()
        ctx.arc(px, py, particle.size, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
      })

      animationRef.current = requestAnimationFrame(animate)
    }

    animationRef.current = requestAnimationFrame(animate)

    return () => {
      window.removeEventListener('resize', handleResize)
      cancelAnimationFrame(animationRef.current)
    }
  }, [centerX, centerY, radiusX, radiusY, isHovered, initParticles])

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none"
      style={{ zIndex: 2 }}
    />
  )
}