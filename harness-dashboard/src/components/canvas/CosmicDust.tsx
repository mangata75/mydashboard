import { useEffect, useRef, useCallback } from 'react'
import type { DustParticle, CanvasSize } from '@/types/cosmic'

interface CosmicDustProps {
  count?: number
}

export default function CosmicDust({ count = 40 }: CosmicDustProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dustRef = useRef<DustParticle[]>([])
  const animationRef = useRef<number>(0)

  const generateDust = useCallback((size: CanvasSize): DustParticle[] => {
    const dust: DustParticle[] = []
    for (let i = 0; i < count; i++) {
      const lifetime = 5000 + Math.random() * 5000
      dust.push({
        id: i,
        x: Math.random() * size.width,
        y: Math.random() * size.height,
        velocity: {
          x: (Math.random() - 0.5) * 0.5,
          y: (Math.random() - 0.5) * 0.5,
        },
        size: 0.5 + Math.random() * 1,
        opacity: 0.3 + Math.random() * 0.4,
        trailLength: 10 + Math.random() * 20,
        lifetime: Math.random() * lifetime,
        maxLifetime: lifetime,
      })
    }
    return dust
  }, [count])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const handleResize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      dustRef.current = generateDust({ width: canvas.width, height: canvas.height })
    }

    handleResize()
    window.addEventListener('resize', handleResize)

    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      dustRef.current.forEach((particle) => {
        // 更新位置
        particle.x += particle.velocity.x
        particle.y += particle.velocity.y
        particle.lifetime -= 16

        // 重生
        if (particle.lifetime <= 0 || 
            particle.x < 0 || particle.x > canvas.width ||
            particle.y < 0 || particle.y > canvas.height) {
          particle.x = Math.random() * canvas.width
          particle.y = Math.random() * canvas.height
          particle.lifetime = particle.maxLifetime
        }

        // 计算透明度（生命周期）
        const lifeOpacity = particle.lifetime / particle.maxLifetime
        const opacity = particle.opacity * lifeOpacity

        // 绘制拖尾
        const gradient = ctx.createLinearGradient(
          particle.x - particle.velocity.x * particle.trailLength,
          particle.y - particle.velocity.y * particle.trailLength,
          particle.x,
          particle.y
        )
        gradient.addColorStop(0, 'rgba(147, 197, 253, 0)')
        gradient.addColorStop(1, `rgba(147, 197, 253, ${opacity})`)

        ctx.beginPath()
        ctx.moveTo(
          particle.x - particle.velocity.x * particle.trailLength,
          particle.y - particle.velocity.y * particle.trailLength
        )
        ctx.lineTo(particle.x, particle.y)
        ctx.strokeStyle = gradient
        ctx.lineWidth = particle.size
        ctx.stroke()

        // 绘制粒子核心
        ctx.beginPath()
        ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(255, 255, 255, ${opacity})`
        ctx.fill()
      })

      animationRef.current = requestAnimationFrame(animate)
    }

    animationRef.current = requestAnimationFrame(animate)

    return () => {
      window.removeEventListener('resize', handleResize)
      cancelAnimationFrame(animationRef.current)
    }
  }, [generateDust])

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none"
      style={{ zIndex: 1 }}
    />
  )
}