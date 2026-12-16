import { useEffect, useRef, useCallback } from 'react'
import type { Comet } from '@/types/cosmic'

export default function CometEffect() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const cometRef = useRef<Comet>({
    id: 0,
    x: -100,
    y: -100,
    velocity: { x: 0, y: 0 },
    tailLength: 50,
    opacity: 0,
    active: false,
    color: '#94b8ff',
  })
  const animationRef = useRef<number>(0)

  // 随机生成彗星
  const spawnComet = useCallback(() => {
    const comet = cometRef.current
    const canvas = canvasRef.current
    if (!canvas) return

    const side = Math.floor(Math.random() * 4) // 0=top, 1=right, 2=bottom, 3=left
    
    switch (side) {
      case 0: // 从顶部
        comet.x = Math.random() * canvas.width
        comet.y = -50
        comet.velocity = { x: (Math.random() - 0.5) * 3, y: 2 + Math.random() * 2 }
        break
      case 1: // 从右侧
        comet.x = canvas.width + 50
        comet.y = Math.random() * canvas.height
        comet.velocity = { x: -(2 + Math.random() * 2), y: (Math.random() - 0.5) * 3 }
        break
      case 2: // 从底部
        comet.x = Math.random() * canvas.width
        comet.y = canvas.height + 50
        comet.velocity = { x: (Math.random() - 0.5) * 3, y: -(2 + Math.random() * 2) }
        break
      case 3: // 从左侧
        comet.x = -50
        comet.y = Math.random() * canvas.height
        comet.velocity = { x: 2 + Math.random() * 2, y: (Math.random() - 0.5) * 3 }
        break
    }

    comet.tailLength = 30 + Math.random() * 40
    comet.opacity = 0.8
    comet.active = true
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const handleResize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
    }

    handleResize()
    window.addEventListener('resize', handleResize)

    // 随机触发彗星（每 10-30 秒）
    const spawnInterval = setInterval(() => {
      if (!cometRef.current.active && Math.random() > 0.5) {
        spawnComet()
      }
    }, 10000 + Math.random() * 20000)

    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const comet = cometRef.current

      if (comet.active) {
        comet.x += comet.velocity.x
        comet.y += comet.velocity.y

        // 绘制彗星尾巴
        const tailGradient = ctx.createLinearGradient(
          comet.x - comet.velocity.x * comet.tailLength,
          comet.y - comet.velocity.y * comet.tailLength,
          comet.x,
          comet.y
        )
        tailGradient.addColorStop(0, 'rgba(147, 197, 253, 0)')
        tailGradient.addColorStop(0.7, `rgba(147, 197, 253, ${comet.opacity * 0.5})`)
        tailGradient.addColorStop(1, `rgba(255, 255, 255, ${comet.opacity})`)

        ctx.beginPath()
        ctx.moveTo(
          comet.x - comet.velocity.x * comet.tailLength,
          comet.y - comet.velocity.y * comet.tailLength
        )
        ctx.lineTo(comet.x, comet.y)
        ctx.strokeStyle = tailGradient
        ctx.lineWidth = 3
        ctx.lineCap = 'round'
        ctx.stroke()

        // 绘制彗星头部光晕
        const headGlow = ctx.createRadialGradient(comet.x, comet.y, 0, comet.x, comet.y, 15)
        headGlow.addColorStop(0, `rgba(255, 255, 255, ${comet.opacity})`)
        headGlow.addColorStop(0.5, `rgba(147, 197, 253, ${comet.opacity * 0.5})`)
        headGlow.addColorStop(1, 'rgba(147, 197, 253, 0)')
        ctx.beginPath()
        ctx.arc(comet.x, comet.y, 15, 0, Math.PI * 2)
        ctx.fillStyle = headGlow
        ctx.fill()

        // 检查是否出界
        if (comet.x < -100 || comet.x > canvas.width + 100 ||
            comet.y < -100 || comet.y > canvas.height + 100) {
          comet.active = false
        }
      }

      animationRef.current = requestAnimationFrame(animate)
    }

    animationRef.current = requestAnimationFrame(animate)

    return () => {
      window.removeEventListener('resize', handleResize)
      clearInterval(spawnInterval)
      cancelAnimationFrame(animationRef.current)
    }
  }, [spawnComet])

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none"
      style={{ zIndex: 3 }}
    />
  )
}