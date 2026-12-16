import { useEffect, useRef } from 'react'
import type { Planet } from '@/types/cosmic'

interface PlanetSystemProps {
  planets?: Planet[]
}

const defaultPlanets: Planet[] = [
  {
    id: 1,
    x: 200,
    y: 150,
    radius: 30,
    color: '#3b82f6',
    glowColor: '#60a5fa',
    glowRadius: 50,
    orbitRadius: 120,
    orbitSpeed: 0.005,
    orbitAngle: 0,
    rotationAngle: 0,
  },
  {
    id: 2,
    x: 500,
    y: 300,
    radius: 45,
    color: '#8b5cf6',
    glowColor: '#a78bfa',
    glowRadius: 70,
    orbitRadius: 180,
    orbitSpeed: -0.003,
    orbitAngle: Math.PI,
    rotationAngle: 0,
  },
  {
    id: 3,
    x: 800,
    y: 200,
    radius: 20,
    color: '#ec4899',
    glowColor: '#f472b6',
    glowRadius: 35,
    orbitRadius: 80,
    orbitSpeed: 0.008,
    orbitAngle: Math.PI / 2,
    rotationAngle: 0,
  },
]

export default function PlanetSystem({ planets = defaultPlanets }: PlanetSystemProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const planetsRef = useRef<Planet[]>(planets.map(p => ({ ...p })))
  const animationRef = useRef<number>(0)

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

    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      planetsRef.current.forEach((planet) => {
        // 更新公转角度
        planet.orbitAngle += planet.orbitSpeed

        // 绘制轨道线
        ctx.beginPath()
        ctx.ellipse(
          planet.x + planet.orbitRadius * Math.cos(planet.orbitAngle),
          planet.y,
          planet.orbitRadius,
          planet.orbitRadius * 0.3,
          0,
          0,
          Math.PI * 2
        )
        ctx.strokeStyle = 'rgba(147, 197, 253, 0.1)'
        ctx.lineWidth = 1
        ctx.stroke()

        // 计算当前位置
        const px = planet.x + planet.orbitRadius * Math.cos(planet.orbitAngle)
        const py = planet.y + planet.orbitRadius * 0.3 * Math.sin(planet.orbitAngle)

        // 绘制光晕
        const glowGradient = ctx.createRadialGradient(px, py, 0, px, py, planet.glowRadius)
        glowGradient.addColorStop(0, planet.glowColor + '40')
        glowGradient.addColorStop(0.5, planet.glowColor + '20')
        glowGradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
        ctx.beginPath()
        ctx.arc(px, py, planet.glowRadius, 0, Math.PI * 2)
        ctx.fillStyle = glowGradient
        ctx.fill()

        // 绘制行星
        const planetGradient = ctx.createRadialGradient(
          px - planet.radius * 0.3,
          py - planet.radius * 0.3,
          0,
          px,
          py,
          planet.radius
        )
        planetGradient.addColorStop(0, '#ffffff')
        planetGradient.addColorStop(0.3, planet.color)
        planetGradient.addColorStop(1, planet.color + '80')

        ctx.beginPath()
        ctx.arc(px, py, planet.radius, 0, Math.PI * 2)
        ctx.fillStyle = planetGradient
        ctx.shadowColor = planet.glowColor
        ctx.shadowBlur = 20
        ctx.fill()
        ctx.shadowBlur = 0
      })

      animationRef.current = requestAnimationFrame(animate)
    }

    animationRef.current = requestAnimationFrame(animate)

    return () => {
      window.removeEventListener('resize', handleResize)
      cancelAnimationFrame(animationRef.current)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none"
      style={{ zIndex: 1 }}
    />
  )
}