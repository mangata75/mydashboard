import { useRef, useEffect, useCallback } from 'react'

// 星辰参数（基于 Kimi 生成的 STAR_PARAMS.json）
const STAR_PARAMS = {
  palette: [
    { hex: '#FFFFFF', weight: 0.4 },
    { hex: '#FFE9C4', weight: 0.25 },
    { hex: '#D4FBFF', weight: 0.2 },
    { hex: '#FFD700', weight: 0.1 },
    { hex: '#FFB6C1', weight: 0.05 },
  ],
  sizeRange: { min: 0.8, max: 2.5 },
  twinkleRange: { min: 2.5, max: 6.0 },
  driftSpeed: 0.03,
  constellationDistance: 130,
  maxConnections: 3,
  lineWidth: 0.8,
  glowIntensity: 0.25,
  meteorChance: 0.006,
  meteorSpeed: { min: 10, max: 16 },
  meteorTrail: { min: 90, max: 140 },
  meteorAngle: { min: -35, max: 35 },
  milkyWay: {
    inner: '#2d1b4e',
    middle: '#5d4e75',
    outer: '#e6e6fa',
    angle: 32,
    width: 180,
  },
}

interface Star {
  id: number
  x: number
  y: number
  size: number
  color: string
  opacity: number
  twinklePhase: number
  twinkleDuration: number
  isBright: boolean
}

interface Meteor {
  id: number
  x: number
  y: number
  velocity: number
  angle: number
  trail: { x: number; y: number }[]
  age: number
  maxAge: number
}

export default function StarFieldCanvas({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const starsRef = useRef<Star[]>([])
  const meteorsRef = useRef<Meteor[]>([])
  const frameRef = useRef(0)
  const lastMeteorRef = useRef(0)

  // 初始化星星
  const initStars = useCallback((width: number, height: number) => {
    const stars: Star[] = []
    const totalStars = 365 // 365 颗星

    for (let i = 0; i < totalStars; i++) {
      // 根据权重选择颜色
      let random = Math.random()
      let color = STAR_PARAMS.palette[0].hex
      let cumWeight = 0
      for (const c of STAR_PARAMS.palette) {
        cumWeight += c.weight
        if (random < cumWeight) {
          color = c.hex
          break
        }
      }

      // 高斯分布大小
      const gaussian = () => {
        const u1 = Math.random()
        const u2 = Math.random()
        return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
      }
      const sizeMean = (STAR_PARAMS.sizeRange.min + STAR_PARAMS.sizeRange.max) / 2
      const sizeStd = (STAR_PARAMS.sizeRange.max - STAR_PARAMS.sizeRange.min) / 4
      let size = sizeMean + gaussian() * sizeStd
      size = Math.max(STAR_PARAMS.sizeRange.min, Math.min(STAR_PARAMS.sizeRange.max, size))

      // 亮星（前15颗）
      const isBright = i < 15

      stars.push({
        id: i,
        x: Math.random() * width,
        y: Math.random() * height,
        size: isBright ? size * 2.5 : size,
        color,
        opacity: 0.3 + Math.random() * 0.7,
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleDuration: STAR_PARAMS.twinkleRange.min + Math.random() * (STAR_PARAMS.twinkleRange.max - STAR_PARAMS.twinkleRange.min),
        isBright,
      })
    }

    starsRef.current = stars
  }, [])

  // 绘制银河带
  const drawMilkyWay = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const { inner, middle, outer, angle } = STAR_PARAMS.milkyWay
    const centerX = width / 2
    const centerY = height / 2
    const radius = Math.max(width, height) * 0.8

    ctx.save()
    ctx.translate(centerX, centerY)
    ctx.rotate((angle * Math.PI) / 180)

    // 椭圆渐变银河
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
    gradient.addColorStop(0, inner + '40')
    gradient.addColorStop(0.3, middle + '30')
    gradient.addColorStop(0.7, outer + '15')
    gradient.addColorStop(1, 'transparent')

    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.ellipse(0, 0, radius, radius * 0.3, 0, 0, Math.PI * 2)
    ctx.fill()

    // 添加粒子
    for (let i = 0; i < 500; i++) {
      const angle = Math.random() * Math.PI * 2
      const r = Math.random() * radius
      const x = Math.cos(angle) * r
      const y = Math.sin(angle) * r * 0.3

      ctx.beginPath()
      ctx.arc(x, y, Math.random() * 1.2, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.random() * 0.15})`
      ctx.fill()
    }

    ctx.restore()
  }, [])

  // 绘制星座连线
  const drawConstellations = useCallback((ctx: CanvasRenderingContext2D) => {
    const stars = starsRef.current
    const { constellationDistance, maxConnections, lineWidth, glowIntensity } = STAR_PARAMS

    // 每 30 帧更新星座
    if (frameRef.current % 30 !== 0) return

    for (let i = 0; i < stars.length; i++) {
      let connections = 0
      for (let j = i + 1; j < stars.length && connections < maxConnections; j++) {
        const dx = stars[i].x - stars[j].x
        const dy = stars[i].y - stars[j].y
        const dist = Math.sqrt(dx * dx + dy * dy)

        if (dist < constellationDistance) {
          const opacity = (1 - dist / constellationDistance) * glowIntensity * stars[i].opacity * stars[j].opacity

          ctx.beginPath()
          ctx.moveTo(stars[i].x, stars[i].y)
          ctx.lineTo(stars[j].x, stars[j].y)
          ctx.strokeStyle = `rgba(255, 255, 255, ${opacity})`
          ctx.lineWidth = lineWidth
          ctx.stroke()

          connections++
        }
      }
    }
  }, [])

  // 绘制星星
  const drawStars = useCallback((ctx: CanvasRenderingContext2D, timestamp: number) => {
    const stars = starsRef.current

    for (const star of stars) {
      // 计算闪烁
      const twinkle = Math.sin((timestamp / 1000) * (Math.PI * 2 / star.twinkleDuration) + star.twinklePhase)
      const opacity = star.opacity * (0.7 + 0.3 * twinkle)

      ctx.beginPath()
      ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2)
      ctx.fillStyle = star.color + Math.floor(opacity * 255).toString(16).padStart(2, '0')
      ctx.fill()

      // 亮星光芒
      if (star.isBright) {
        const gradient = ctx.createRadialGradient(star.x, star.y, 0, star.x, star.y, star.size * 4)
        gradient.addColorStop(0, star.color + 'aa')
        gradient.addColorStop(0.5, star.color + '44')
        gradient.addColorStop(1, 'transparent')

        ctx.beginPath()
        ctx.arc(star.x, star.y, star.size * 4, 0, Math.PI * 2)
        ctx.fillStyle = gradient
        ctx.fill()
      }
    }
  }, [])

  // 更新流星
  const updateMeteors = useCallback((width: number, height: number) => {
    const now = Date.now()
    const meteors = meteorsRef.current

    // 移除过期流星
    meteorsRef.current = meteors.filter(m => m.age < m.maxAge)

    // 随机生成新流星
    if (Math.random() < STAR_PARAMS.meteorChance && now - lastMeteorRef.current > 3000) {
      const velocity = STAR_PARAMS.meteorSpeed.min + Math.random() * (STAR_PARAMS.meteorSpeed.max - STAR_PARAMS.meteorSpeed.min)
      const angle = (STAR_PARAMS.meteorAngle.min + Math.random() * (STAR_PARAMS.meteorAngle.max - STAR_PARAMS.meteorAngle.min)) * Math.PI / 180

      meteorsRef.current.push({
        id: Date.now(),
        x: Math.random() * width * 0.3,
        y: Math.random() * height * 0.3,
        velocity,
        angle,
        trail: [],
        age: 0,
        maxAge: 120,
      })

      lastMeteorRef.current = now
    }
  }, [])

  // 绘制流星
  const drawMeteors = useCallback((ctx: CanvasRenderingContext2D) => {
    for (const meteor of meteorsRef.current) {
      // 更新位置
      meteor.x += Math.cos(meteor.angle) * meteor.velocity
      meteor.y += Math.sin(meteor.angle) * meteor.velocity
      meteor.age++

      // 添加拖尾点
      meteor.trail.unshift({ x: meteor.x, y: meteor.y })
      if (meteor.trail.length > 20) meteor.trail.pop()

      // 绘制拖尾
      for (let i = 0; i < meteor.trail.length; i++) {
        const alpha = (1 - i / meteor.trail.length) * (1 - meteor.age / meteor.maxAge)
        const size = 2 * (1 - i / meteor.trail.length)

        ctx.beginPath()
        ctx.arc(meteor.trail[i].x, meteor.trail[i].y, size, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.8})`
        ctx.fill()
      }

      // 流星头部
      ctx.beginPath()
      ctx.arc(meteor.x, meteor.y, 3, 0, Math.PI * 2)
      ctx.fillStyle = '#FFFFFF'
      ctx.fill()
    }
  }, [])

  // 动画循环
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const resize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      initStars(canvas.width, canvas.height)
    }

    resize()
    window.addEventListener('resize', resize)

    let animationId: number
    const animate = (timestamp: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      // 1. 银河带（静态，只绘制一次）
      if (frameRef.current === 0) {
        drawMilkyWay(ctx, canvas.width, canvas.height)
      }

      // 2. 星座连线
      drawConstellations(ctx)

      // 3. 星星
      drawStars(ctx, timestamp)

      // 4. 流星
      updateMeteors(canvas.width, canvas.height)
      drawMeteors(ctx)

      frameRef.current++
      animationId = requestAnimationFrame(animate)
    }

    animationId = requestAnimationFrame(animate)

    return () => {
      window.removeEventListener('resize', resize)
      cancelAnimationFrame(animationId)
    }
  }, [initStars, drawMilkyWay, drawConstellations, drawStars, updateMeteors, drawMeteors])

  return (
    <canvas
      ref={canvasRef}
      className={`fixed inset-0 pointer-events-none ${className || ''}`}
      style={{ zIndex: 0 }}
    />
  )
}