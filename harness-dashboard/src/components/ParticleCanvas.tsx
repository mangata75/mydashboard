import { useEffect, useRef, useCallback } from 'react'

interface Particle {
  x: number
  y: number
  radius: number
  baseOpacity: number
  opacity: number
  velocity: { x: number; y: number }
  twinkleSpeed: number
  twinklePhase: number
}

interface ParticleCanvasProps {
  particleCount?: number
  className?: string
}

function ParticleCanvas({ particleCount = 100, className }: ParticleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const particlesRef = useRef<Particle[]>([])
  const mouseRef = useRef({ x: 0, y: 0, active: false })
  const animationRef = useRef<number>(0)
  const startTimeRef = useRef<number>(0)

  // 初始化粒子
  const initParticles = useCallback((width: number, height: number) => {
    const particles: Particle[] = []
    for (let i = 0; i < particleCount; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: Math.random() * 2 + 0.5,
        baseOpacity: Math.random() * 0.5 + 0.3,
        opacity: 0,
        velocity: {
          x: (Math.random() - 0.5) * 0.3,
          y: (Math.random() - 0.5) * 0.3,
        },
        twinkleSpeed: Math.random() * 0.02 + 0.01,
        twinklePhase: Math.random() * Math.PI * 2,
      })
    }
    particlesRef.current = particles
  }, [particleCount])

  // 动画循环
  const animate = useCallback((timestamp: number) => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const width = canvas.width
    const height = canvas.height
    const particles = particlesRef.current
    const mouse = mouseRef.current

    // 计算加载进度（前2秒渐亮）
    const elapsed = timestamp - startTimeRef.current
    const loadProgress = Math.min(elapsed / 2000, 1)

    // 清空画布，绘制渐变背景
    const gradient = ctx.createLinearGradient(0, 0, 0, height)
    gradient.addColorStop(0, '#0a0a1a')
    gradient.addColorStop(0.5, '#0d1033')
    gradient.addColorStop(1, '#0a0a1a')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, width, height)

    // 更新和绘制粒子
    particles.forEach((p) => {
      // 更新位置
      p.x += p.velocity.x
      p.y += p.velocity.y

      // 边界检测
      if (p.x < 0) p.x = width
      if (p.x > width) p.x = 0
      if (p.y < 0) p.y = height
      if (p.y > height) p.y = 0

      // 闪烁效果
      p.twinklePhase += p.twinkleSpeed
      const twinkle = (Math.sin(p.twinklePhase) + 1) / 2
      p.opacity = p.baseOpacity * twinkle * loadProgress

      // 鼠标交互
      if (mouse.active) {
        const dx = p.x - mouse.x
        const dy = p.y - mouse.y
        const dist = Math.sqrt(dx * dx + dy * dy)
        if (dist < 150) {
          const force = (150 - dist) / 150
          p.x += (dx / dist) * force * 2
          p.y += (dy / dist) * force * 2
        }
      }

      // 绘制粒子
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(147, 197, 253, ${p.opacity})`
      ctx.fill()

      // 添加光晕
      if (p.opacity > 0.3) {
        const glowGradient = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius * 3)
        glowGradient.addColorStop(0, `rgba(147, 197, 253, ${p.opacity * 0.3})`)
        glowGradient.addColorStop(1, 'rgba(147, 197, 253, 0)')
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.radius * 3, 0, Math.PI * 2)
        ctx.fillStyle = glowGradient
        ctx.fill()
      }
    })

    animationRef.current = requestAnimationFrame(animate)
  }, [])

  // 初始化
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const handleResize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      initParticles(canvas.width, canvas.height)
    }

    handleResize()
    window.addEventListener('resize', handleResize)

    startTimeRef.current = performance.now()
    animationRef.current = requestAnimationFrame(animate)

    return () => {
      window.removeEventListener('resize', handleResize)
      cancelAnimationFrame(animationRef.current)
    }
  }, [initParticles, animate])

  // 鼠标事件
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      mouseRef.current.x = e.clientX
      mouseRef.current.y = e.clientY
      mouseRef.current.active = true
    }

    const handleMouseLeave = () => {
      mouseRef.current.active = false
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseleave', handleMouseLeave)

    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseleave', handleMouseLeave)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className={`fixed inset-0 pointer-events-none ${className}`}
      style={{ zIndex: 0 }}
    />
  )
}

export default ParticleCanvas
