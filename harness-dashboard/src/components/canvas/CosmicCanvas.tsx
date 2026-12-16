import { useRef, useEffect, useCallback, useState } from 'react'

// ============== 宇宙参数（Kimi-K2.5 生成）==============

const COSMIC = {
  nebula: {
    layers: [
      { color: '#6B4EE6', rotationSpeed: 0.5, blobs: { count: 30, sizeRange: [100, 300], opacityRange: [0.15, 0.35] } },
      { color: '#2563EB', rotationSpeed: -0.3, blobs: { count: 40, sizeRange: [80, 250], opacityRange: [0.1, 0.25] } },
      { color: '#DB2777', rotationSpeed: 0.2, blobs: { count: 25, sizeRange: [120, 350], opacityRange: [0.12, 0.3] } },
    ],
  },
  colors: {
    background: ['#0F0C29', '#302B63', '#24243E'],
    accent: { primary: '#8B5CF6', secondary: '#3B82F6', tertiary: '#EC4899', quaternary: '#10B981' },
    ui: { textPrimary: '#E0E7FF', textSecondary: '#94A3B8', highlight: '#FBBF24' },
  },
}

// ============== 类型定义 ==============

interface Star {
  id: number
  x: number
  y: number
  size: number
  color: string
  opacity: number
  twinklePhase: number
  twinkleSpeed: number
  isMain: boolean
  glowRadius?: number
  pulsePhase?: number
}

interface Planet {
  id: string
  name: string
  color: string
  secondaryColor: string
  radius: number
  orbitRadius: number
  orbitSpeed: number
  orbitAngle: number
  glow: { radius: number; color: string }
}

interface OrbitParticle {
  planetId: string
  angle: number
  speed: number
  size: number
  color: string
  trail: { x: number; y: number }[]
}

interface CosmicDust {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  color: string
  size: number
  trail: { x: number; y: number }[]
}

interface Comet {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  tail: { x: number; y: number; opacity: number }[]
  age: number
  maxAge: number
}

// ============== 主组件 ==============

export default function CosmicCanvas({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 })
  
  // 数据 refs
  const starsRef = useRef<Star[]>([])
  const planetsRef = useRef<Planet[]>([])
  const orbitParticlesRef = useRef<OrbitParticle[]>([])
  const dustRef = useRef<CosmicDust[]>([])
  const cometsRef = useRef<Comet[]>([])
  const nebulaBlobsRef = useRef<Array<{ layer: number; x: number; y: number; size: number; opacity: number }>>([])
  const frameRef = useRef(0)

  // ============== 初始化 ==============

  const initAll = useCallback((width: number, height: number) => {

    // 1. 初始化星云模糊块
    const nebulaBlobs: typeof nebulaBlobsRef.current = []
    COSMIC.nebula.layers.forEach((layer, layerIdx) => {
      for (let i = 0; i < layer.blobs.count; i++) {
        nebulaBlobs.push({
          layer: layerIdx,
          x: Math.random() * width,
          y: Math.random() * height,
          size: layer.blobs.sizeRange[0] + Math.random() * (layer.blobs.sizeRange[1] - layer.blobs.sizeRange[0]),
          opacity: layer.blobs.opacityRange[0] + Math.random() * (layer.blobs.opacityRange[1] - layer.blobs.opacityRange[0]),
        })
      }
    })
    nebulaBlobsRef.current = nebulaBlobs

    // 2. 初始化星辰（365颗）
    const stars: Star[] = []
    const mainColors = ['#FFFFFF', '#FFF4E6', '#FFE4B5', '#E0F7FA']
    const normalColors = ['#E0E7FF', '#C7D2FE', '#DDD6FE']

    // 15颗主星
    for (let i = 0; i < 15; i++) {
      stars.push({
        id: i,
        x: Math.random() * width,
        y: Math.random() * height,
        size: 2.5 + Math.random() * 2.5,
        color: mainColors[Math.floor(Math.random() * mainColors.length)],
        opacity: 0.8,
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleSpeed: 0.001 + Math.random() * 0.002,
        isMain: true,
        glowRadius: 20 + Math.random() * 30,
        pulsePhase: Math.random() * Math.PI * 2,
      })
    }

    // 150颗普通星
    for (let i = 15; i < 165; i++) {
      stars.push({
        id: i,
        x: Math.random() * width,
        y: Math.random() * height,
        size: 1 + Math.random() * 2,
        color: normalColors[Math.floor(Math.random() * normalColors.length)],
        opacity: 0.4 + Math.random() * 0.6,
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleSpeed: 0.0005 + Math.random() * 0.002,
        isMain: false,
      })
    }

    // 200颗远星（静态）
    for (let i = 165; i < 365; i++) {
      stars.push({
        id: i,
        x: Math.random() * width,
        y: Math.random() * height,
        size: 0.5 + Math.random() * 0.5,
        color: '#94A3B8',
        opacity: 0.6,
        twinklePhase: 0,
        twinkleSpeed: 0,
        isMain: false,
      })
    }

    starsRef.current = stars

    // 3. 初始化行星
    const planetData = [
      { id: 'gas_giant', name: 'Aurelius', color: '#F59E0B', secondaryColor: '#D97706', radius: 40, orbitRadius: Math.min(width, height) * 0.25, orbitSpeed: 0.0005, glow: { radius: 60, color: 'rgba(245, 158, 11, 0.4)' } },
      { id: 'ice_world', name: 'Cryonia', color: '#3B82F6', secondaryColor: '#1E40AF', radius: 25, orbitRadius: Math.min(width, height) * 0.4, orbitSpeed: 0.0003, glow: { radius: 40, color: 'rgba(59, 130, 246, 0.5)' } },
      { id: 'terrestrial', name: 'Terra Nova', color: '#10B981', secondaryColor: '#059669', radius: 18, orbitRadius: Math.min(width, height) * 0.55, orbitSpeed: 0.0002, glow: { radius: 30, color: 'rgba(16, 185, 129, 0.45)' } },
    ]

    planetsRef.current = planetData.map(p => ({
      ...p,
      orbitAngle: Math.random() * Math.PI * 2,
    }))

    // 4. 初始化轨道粒子
    const orbitParticles: OrbitParticle[] = []
    const orbitParticleConfigs = [
      { planetId: 'gas_giant', count: 25, speed: 0.008, size: 2, color: '#FCD34D' },
      { planetId: 'ice_world', count: 20, speed: 0.005, size: 1.5, color: '#93C5FD' },
      { planetId: 'terrestrial', count: 15, speed: 0.003, size: 1.2, color: '#6EE7B7' },
    ]

    orbitParticleConfigs.forEach(config => {
      const planet = planetsRef.current.find(p => p.id === config.planetId)
      if (!planet) return

      for (let i = 0; i < config.count; i++) {
        orbitParticles.push({
          planetId: config.planetId,
          angle: Math.random() * Math.PI * 2,
          speed: config.speed,
          size: config.size,
          color: config.color,
          trail: [],
        })
      }
    })

    orbitParticlesRef.current = orbitParticles

    // 5. 初始化宇宙尘埃
    const dust: CosmicDust[] = []
    const dustColors = ['#FFE4B6', '#C084FC', '#60A5FA', '#F472B6']

    for (let i = 0; i < 50; i++) {
      const angle = Math.random() * Math.PI * 2
      const speed = 0.2 + Math.random() * 0.8

      dust.push({
        id: i,
        x: Math.random() * width,
        y: Math.random() * height,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: dustColors[Math.floor(Math.random() * dustColors.length)],
        size: 1.5,
        trail: [],
      })
    }

    dustRef.current = dust

    // 6. 初始化彗星列表（空）
    cometsRef.current = []
  }, [])

  // ============== 绘制函数 ==============

  const drawBackground = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number) => {
    // 径向渐变背景
    const gradient = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.max(width, height) * 0.7)
    gradient.addColorStop(0, COSMIC.colors.background[0])
    gradient.addColorStop(0.5, COSMIC.colors.background[1])
    gradient.addColorStop(1, COSMIC.colors.background[2])

    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, width, height)
  }, [])

  const drawNebula = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number, time: number) => {
    const centerX = width / 2
    const centerY = height / 2

    ctx.save()
    ctx.translate(centerX, centerY)

    nebulaBlobsRef.current.forEach((blob) => {
      const layer = COSMIC.nebula.layers[blob.layer]
      const rotationOffset = time * layer.rotationSpeed * 0.0001

      const x = blob.x - centerX
      const y = blob.y - centerY

      // 旋转偏移
      const rotatedX = x * Math.cos(rotationOffset) - y * Math.sin(rotationOffset)
      const rotatedY = x * Math.sin(rotationOffset) + y * Math.cos(rotationOffset)

      // 绘制模糊圆点
      const gradient = ctx.createRadialGradient(rotatedX, rotatedY, 0, rotatedX, rotatedY, blob.size)
      gradient.addColorStop(0, layer.color + Math.floor(blob.opacity * 255).toString(16).padStart(2, '0'))
      gradient.addColorStop(1, 'transparent')

      ctx.beginPath()
      ctx.arc(rotatedX, rotatedY, blob.size, 0, Math.PI * 2)
      ctx.fillStyle = gradient
      ctx.fill()
    })

    ctx.restore()
  }, [])

  const drawStars = useCallback((ctx: CanvasRenderingContext2D, time: number, mouseX: number, mouseY: number, width: number, height: number) => {
    const centerX = width / 2
    const centerY = height / 2

    starsRef.current.forEach(star => {
      // 视差偏移
      const parallaxStrength = star.isMain ? 30 : 10
      const dx = (mouseX - centerX) / centerX * parallaxStrength
      const dy = (mouseY - centerY) / centerY * parallaxStrength

      const drawX = star.x + dx
      const drawY = star.y + dy

      // 闪烁动画
      let opacity = star.opacity
      if (star.twinkleSpeed > 0) {
        const twinkle = Math.sin(time * star.twinkleSpeed + star.twinklePhase)
        opacity = star.opacity * (0.7 + 0.3 * twinkle)
      }

      // 主星光芒
      if (star.isMain && star.glowRadius && star.pulsePhase !== undefined) {
        const pulse = Math.sin(time * 0.001 + star.pulsePhase)
        const glowSize = star.glowRadius * (1 + 0.2 * pulse)

        const glow = ctx.createRadialGradient(drawX, drawY, 0, drawX, drawY, glowSize)
        glow.addColorStop(0, star.color + 'aa')
        glow.addColorStop(0.5, star.color + '44')
        glow.addColorStop(1, 'transparent')

        ctx.beginPath()
        ctx.arc(drawX, drawY, glowSize, 0, Math.PI * 2)
        ctx.fillStyle = glow
        ctx.fill()
      }

      // 绘制星星
      ctx.beginPath()
      ctx.arc(drawX, drawY, star.size, 0, Math.PI * 2)
      ctx.fillStyle = star.color + Math.floor(opacity * 255).toString(16).padStart(2, '0')
      ctx.fill()
    })
  }, [])

  const drawConstellations = useCallback((ctx: CanvasRenderingContext2D, mouseX: number, mouseY: number, width: number, height: number) => {
    // 每 30 帧更新星座连线
    if (frameRef.current % 30 !== 0) return

    const stars = starsRef.current.filter(s => !s.isMain && s.twinkleSpeed > 0)
    const centerX = width / 2
    const centerY = height / 2

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    for (let i = 0; i < stars.length; i++) {
      let connections = 0
      for (let j = i + 1; j < stars.length && connections < 3; j++) {
        const dx = stars[i].x - stars[j].x
        const dy = stars[i].y - stars[j].y
        const dist = Math.sqrt(dx * dx + dy * dy)

        if (dist < 130) {
          const parallaxStrength = 10
          const mx = (mouseX - centerX) / centerX * parallaxStrength
          const my = (mouseY - centerY) / centerY * parallaxStrength

          const opacity = (1 - dist / 130) * 0.15 * stars[i].opacity * stars[j].opacity

          ctx.beginPath()
          ctx.moveTo(stars[i].x + mx, stars[i].y + my)
          ctx.lineTo(stars[j].x + mx, stars[j].y + my)
          ctx.strokeStyle = `rgba(255, 255, 255, ${opacity})`
          ctx.lineWidth = 0.8
          ctx.stroke()

          connections++
        }
      }
    }

    ctx.restore()
  }, [])

  const drawPlanets = useCallback((ctx: CanvasRenderingContext2D, _time: number, width: number, height: number) => {
    const centerX = width / 2
    const centerY = height / 2

    planetsRef.current.forEach(planet => {
      // 更新轨道角度
      planet.orbitAngle += planet.orbitSpeed

      const x = centerX + Math.cos(planet.orbitAngle) * planet.orbitRadius
      const y = centerY + Math.sin(planet.orbitAngle) * planet.orbitRadius * 0.6 // 椭圆轨道

      // 绘制轨道线
      ctx.beginPath()
      ctx.ellipse(centerX, centerY, planet.orbitRadius, planet.orbitRadius * 0.6, 0, 0, Math.PI * 2)
      ctx.strokeStyle = planet.color + '20'
      ctx.lineWidth = 1
      ctx.stroke()

      // 绘制行星光晕
      const glow = ctx.createRadialGradient(x, y, 0, x, y, planet.glow.radius)
      glow.addColorStop(0, planet.glow.color)
      glow.addColorStop(1, 'transparent')

      ctx.beginPath()
      ctx.arc(x, y, planet.glow.radius, 0, Math.PI * 2)
      ctx.fillStyle = glow
      ctx.fill()

      // 绘制行星本体（带渐变）
      const planetGradient = ctx.createRadialGradient(x - planet.radius * 0.3, y - planet.radius * 0.3, 0, x, y, planet.radius)
      planetGradient.addColorStop(0, planet.color)
      planetGradient.addColorStop(1, planet.secondaryColor)

      ctx.beginPath()
      ctx.arc(x, y, planet.radius, 0, Math.PI * 2)
      ctx.fillStyle = planetGradient
      ctx.fill()
    })
  }, [])

  const drawOrbitParticles = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const centerX = width / 2
    const centerY = height / 2

    orbitParticlesRef.current.forEach(particle => {
      const planet = planetsRef.current.find(p => p.id === particle.planetId)
      if (!planet) return

      // 更新角度
      particle.angle += particle.speed

      const x = centerX + Math.cos(particle.angle) * planet.orbitRadius
      const y = centerY + Math.sin(particle.angle) * planet.orbitRadius * 0.6

      // 添加拖尾点
      particle.trail.unshift({ x, y })
      if (particle.trail.length > 10) particle.trail.pop()

      // 绘制拖尾
      particle.trail.forEach((point, idx) => {
        const alpha = (1 - idx / particle.trail.length) * 0.6
        const size = particle.size * (1 - idx / particle.trail.length)

        ctx.beginPath()
        ctx.arc(point.x, point.y, size, 0, Math.PI * 2)
        ctx.fillStyle = particle.color + Math.floor(alpha * 255).toString(16).padStart(2, '0')
        ctx.fill()
      })
    })
  }, [])

  const drawCosmicDust = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number) => {
    dustRef.current.forEach(dust => {
      // 更新位置
      dust.x += dust.vx
      dust.y += dust.vy

      // 边界反弹
      if (dust.x < 0 || dust.x > width) dust.vx *= -1
      if (dust.y < 0 || dust.y > height) dust.vy *= -1

      // 添加拖尾点
      dust.trail.unshift({ x: dust.x, y: dust.y })
      if (dust.trail.length > 5) dust.trail.pop()

      // 绘制拖尾
      dust.trail.forEach((point, idx) => {
        const alpha = (1 - idx / dust.trail.length) * 0.5

        ctx.beginPath()
        ctx.arc(point.x, point.y, dust.size, 0, Math.PI * 2)
        ctx.fillStyle = dust.color + Math.floor(alpha * 255).toString(16).padStart(2, '0')
        ctx.fill()
      })
    })
  }, [])

  const drawComets = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number) => {
    // 随机生成彗星
    if (Math.random() < 0.001 && cometsRef.current.length < 2) {
      const angle = (30 + Math.random() * 120) * Math.PI / 180
      const speed = 5 + Math.random() * 10

      cometsRef.current.push({
        id: Date.now(),
        x: Math.random() * width * 0.3,
        y: Math.random() * height * 0.3,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        tail: [],
        age: 0,
        maxAge: 150,
      })
    }

    // 更新和绘制彗星
    cometsRef.current = cometsRef.current.filter(comet => {
      comet.x += comet.vx
      comet.y += comet.vy
      comet.age++

      // 添加尾巴点
      comet.tail.unshift({ x: comet.x, y: comet.y, opacity: 1 })
      if (comet.tail.length > 25) comet.tail.pop()

      // 绘制尾巴
      const tailColors = ['#60A5FA', '#A78BFA', '#F472B6']
      comet.tail.forEach((point, idx) => {
        const alpha = (1 - idx / comet.tail.length) * (1 - comet.age / comet.maxAge) * 0.8
        const size = 3 * (1 - idx / comet.tail.length)

        ctx.beginPath()
        ctx.arc(point.x, point.y, size, 0, Math.PI * 2)
        ctx.fillStyle = tailColors[idx % tailColors.length] + Math.floor(alpha * 255).toString(16).padStart(2, '0')
        ctx.fill()
      })

      // 绘制头部
      const headGlow = ctx.createRadialGradient(comet.x, comet.y, 0, comet.x, comet.y, 8)
      headGlow.addColorStop(0, '#FFFFFF')
      headGlow.addColorStop(1, 'transparent')

      ctx.beginPath()
      ctx.arc(comet.x, comet.y, 8, 0, Math.PI * 2)
      ctx.fillStyle = headGlow
      ctx.fill()

      return comet.age < comet.maxAge && comet.x < width && comet.y < height
    })
  }, [])

  // ============== 动画循环 ==============

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const resize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      initAll(canvas.width, canvas.height)
    }

    resize()
    window.addEventListener('resize', resize)

    const handleMouseMove = (e: MouseEvent) => {
      setMousePos({ x: e.clientX, y: e.clientY })
    }
    window.addEventListener('mousemove', handleMouseMove)

    let animationId: number
    const animate = (time: number) => {
      // 清除画布（带残影效果）
      ctx.fillStyle = 'rgba(15, 12, 41, 0.15)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      // 绘制所有层
      drawBackground(ctx, canvas.width, canvas.height)
      drawNebula(ctx, canvas.width, canvas.height, time)
      drawConstellations(ctx, mousePos.x, mousePos.y, canvas.width, canvas.height)
      drawStars(ctx, time, mousePos.x, mousePos.y, canvas.width, canvas.height)
      drawPlanets(ctx, time, canvas.width, canvas.height)
      drawOrbitParticles(ctx, canvas.width, canvas.height)
      drawCosmicDust(ctx, canvas.width, canvas.height)
      drawComets(ctx, canvas.width, canvas.height)

      frameRef.current++
      animationId = requestAnimationFrame(animate)
    }

    animationId = requestAnimationFrame(animate)

    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', handleMouseMove)
      cancelAnimationFrame(animationId)
    }
  }, [initAll, drawBackground, drawNebula, drawConstellations, drawStars, drawPlanets, drawOrbitParticles, drawCosmicDust, drawComets, mousePos.x, mousePos.y])

  return (
    <canvas
      ref={canvasRef}
      className={`fixed inset-0 ${className || ''}`}
      style={{ zIndex: 0 }}
    />
  )
}