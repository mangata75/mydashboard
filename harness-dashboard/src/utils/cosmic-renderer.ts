// 宇宙渲染工具函数

import type { Star, ConstellationLine, CanvasSize } from '@/types/cosmic'

// 生成随机星辰
export function generateStars(count: number, size: CanvasSize): Star[] {
  const stars: Star[] = []
  const colors = ['#ffffff', '#94b8ff', '#c4a1ff', '#ff9ecd']

  for (let i = 0; i < count; i++) {
    stars.push({
      id: i,
      x: Math.random() * size.width,
      y: Math.random() * size.height,
      radius: Math.random() * 2 + 0.5,
      baseOpacity: Math.random() * 0.5 + 0.3,
      opacity: 0,
      twinkleSpeed: Math.random() * 0.02 + 0.01,
      twinklePhase: Math.random() * Math.PI * 2,
      color: colors[Math.floor(Math.random() * colors.length)],
      distanceFactor: Math.random() * 2 + 0.5,
    })
  }

  return stars
}

// 计算星座连线
export function calculateConstellations(
  stars: Star[],
  maxDistance: number = 80
): ConstellationLine[] {
  const lines: ConstellationLine[] = []

  // 每 30 帧更新一次，随机选择相近星星连线
  const eligibleStars = stars.filter(s => s.radius > 1.5)
  const lineCount = Math.min(eligibleStars.length / 10, 15)

  for (let i = 0; i < lineCount; i++) {
    const starA = eligibleStars[Math.floor(Math.random() * eligibleStars.length)]
    const starB = eligibleStars[Math.floor(Math.random() * eligibleStars.length)]

    if (starA && starB && starA.id !== starB.id) {
      const distance = Math.sqrt(
        Math.pow(starA.x - starB.x, 2) + Math.pow(starA.y - starB.y, 2)
      )

      if (distance < maxDistance) {
        lines.push({
          starAId: starA.id,
          starBId: starB.id,
          opacity: 0.15 + Math.random() * 0.15,
        })
      }
    }
  }

  return lines
}

// 绘制星辰
export function drawStars(
  ctx: CanvasRenderingContext2D,
  stars: Star[],
  loadProgress: number
): void {
  stars.forEach((star) => {
    const parallaxX = 0 // 将在组件中计算
    const parallaxY = 0

    const x = star.x + parallaxX
    const y = star.y + parallaxY
    const opacity = star.opacity * loadProgress

    // 绘制星星
    ctx.beginPath()
    ctx.arc(x, y, star.radius, 0, Math.PI * 2)
    ctx.fillStyle = star.color.replace(')', `, ${opacity})`).replace('#', 'rgba(')
    
    // 转换颜色格式
    const r = parseInt(star.color.slice(1, 3), 16)
    const g = parseInt(star.color.slice(3, 5), 16)
    const b = parseInt(star.color.slice(5, 7), 16)
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${opacity})`
    ctx.fill()

    // 光晕
    if (opacity > 0.3) {
      const glowGradient = ctx.createRadialGradient(x, y, 0, x, y, star.radius * 3)
      glowGradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${opacity * 0.3})`)
      glowGradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
      ctx.beginPath()
      ctx.arc(x, y, star.radius * 3, 0, Math.PI * 2)
      ctx.fillStyle = glowGradient
      ctx.fill()
    }
  })
}

// 绘制星座连线
export function drawConstellations(
  ctx: CanvasRenderingContext2D,
  stars: Star[],
  lines: ConstellationLine[]
): void {
  const starMap = new Map(stars.map(s => [s.id, s]))

  lines.forEach((line) => {
    const starA = starMap.get(line.starAId)
    const starB = starMap.get(line.starBId)

    if (starA && starB) {
      ctx.beginPath()
      ctx.moveTo(starA.x, starA.y)
      ctx.lineTo(starB.x, starB.y)
      ctx.strokeStyle = `rgba(147, 197, 253, ${line.opacity})`
      ctx.lineWidth = 0.5
      ctx.stroke()
    }
  })
}

// 更新星辰闪烁
export function updateStarTwinkle(stars: Star[]): Star[] {
  return stars.map((star) => ({
    ...star,
    twinklePhase: star.twinklePhase + star.twinkleSpeed,
    opacity: star.baseOpacity * (Math.sin(star.twinklePhase) + 1) / 2,
  }))
}