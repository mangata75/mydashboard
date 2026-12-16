import { useEffect, useRef, useCallback } from 'react'
import type { CosmicState, NebulaLayer } from '@/types/cosmic'
import { generateStars, calculateConstellations, updateStarTwinkle, drawStars, drawConstellations } from '@/utils/cosmic-renderer'

interface CosmicBackgroundProps {
  particleCount?: number
  onStateChange?: (state: CosmicState) => void
}

export default function CosmicBackground({ 
  particleCount = 150,
  onStateChange 
}: CosmicBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<CosmicState | null>(null)
  const startTimeRef = useRef<number>(0)
  const animationRef = useRef<number>(0)

  // 初始化宇宙状态
  const initState = useCallback((width: number, height: number): CosmicState => {
    const stars = generateStars(particleCount, { width, height })
    
    // 星云层
    const nebulaLayers: NebulaLayer[] = [
      {
        x: width * 0.3,
        y: height * 0.3,
        radius: 300,
        colorStops: [
          { offset: 0, color: 'rgba(147, 51, 234, 0.3)' },
          { offset: 0.5, color: 'rgba(79, 70, 229, 0.1)' },
          { offset: 1, color: 'rgba(0, 0, 0, 0)' },
        ],
        rotationSpeed: 0.001,
        currentRotation: 0,
      },
      {
        x: width * 0.7,
        y: height * 0.6,
        radius: 250,
        colorStops: [
          { offset: 0, color: 'rgba(236, 72, 153, 0.25)' },
          { offset: 0.6, color: 'rgba(59, 130, 246, 0.1)' },
          { offset: 1, color: 'rgba(0, 0, 0, 0)' },
        ],
        rotationSpeed: -0.0015,
        currentRotation: 0,
      },
    ]

    return {
      stars,
      planets: [],
      dust: [],
      orbitRings: [],
      comets: [],
      constellationLines: [],
      nebulaLayers,
      mouse: { x: 0, y: 0, active: false },
      canvasSize: { width, height },
      frameCount: 0,
      hoveredStageId: null,
    }
  }, [particleCount])

  // 绘制星云
  const drawNebula = useCallback((ctx: CanvasRenderingContext2D, layers: NebulaLayer[], loadProgress: number) => {
    layers.forEach((layer) => {
      const gradient = ctx.createRadialGradient(
        layer.x, layer.y, 0,
        layer.x, layer.y, layer.radius
      )
      
      layer.colorStops.forEach((stop) => {
        const opacity = parseFloat(stop.color.match(/[\d.]+(?=\)$)/)?.[0] || '0') * loadProgress
        const baseColor = stop.color.replace(/[\d.]+(?=\)$)/, String(opacity))
        gradient.addColorStop(stop.offset, baseColor)
      })

      ctx.save()
      ctx.translate(layer.x, layer.y)
      ctx.rotate(layer.currentRotation)
      ctx.translate(-layer.x, -layer.y)
      
      ctx.beginPath()
      ctx.arc(layer.x, layer.y, layer.radius, 0, Math.PI * 2)
      ctx.fillStyle = gradient
      ctx.fill()
      ctx.restore()
    })
  }, [])

  // 主动画循环
  const animate = useCallback((timestamp: number) => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !stateRef.current) return

    const state = stateRef.current
    const elapsed = timestamp - startTimeRef.current
    const loadProgress = Math.min(elapsed / 2000, 1)

    // 清空画布，绘制渐变背景
    const bgGradient = ctx.createLinearGradient(0, 0, 0, state.canvasSize.height)
    bgGradient.addColorStop(0, '#0a0a1a')
    bgGradient.addColorStop(0.5, '#0d1033')
    bgGradient.addColorStop(1, '#0a0a1a')
    ctx.fillStyle = bgGradient
    ctx.fillRect(0, 0, state.canvasSize.width, state.canvasSize.height)

    // 更新星云旋转
    state.nebulaLayers.forEach((layer) => {
      layer.currentRotation += layer.rotationSpeed
    })

    // 绘制星云
    drawNebula(ctx, state.nebulaLayers, loadProgress)

    // 更新星辰闪烁
    state.stars = updateStarTwinkle(state.stars)

    // 每 30 帧更新星座连线
    if (state.frameCount % 30 === 0) {
      state.constellationLines = calculateConstellations(state.stars, 80)
    }

    // 绘制星辰
    drawStars(ctx, state.stars, loadProgress)

    // 绘制星座连线
    drawConstellations(ctx, state.stars, state.constellationLines)

    state.frameCount++

    if (onStateChange) {
      onStateChange(state)
    }

    animationRef.current = requestAnimationFrame(animate)
  }, [drawNebula, onStateChange])

  // 初始化
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const handleResize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      stateRef.current = initState(canvas.width, canvas.height)
    }

    handleResize()
    window.addEventListener('resize', handleResize)

    startTimeRef.current = performance.now()
    animationRef.current = requestAnimationFrame(animate)

    return () => {
      window.removeEventListener('resize', handleResize)
      cancelAnimationFrame(animationRef.current)
    }
  }, [initState, animate])

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none"
      style={{ zIndex: 0 }}
    />
  )
}