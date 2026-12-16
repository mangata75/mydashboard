import { useRef, useEffect } from 'react'
import type { StarParams } from '@/types/star'

// 加载星辰参数
export function useStarParams(): StarParams | null {
  const paramsRef = useRef<StarParams | null>(null)

  useEffect(() => {
    // 参数已硬编码在组件中，避免异步加载
    paramsRef.current = {
      starColorScheme: {
        palette: [
          { hex: '#FFFFFF', type: 'pure_white', weight: 0.4 },
          { hex: '#FFE9C4', type: 'warm_glow', weight: 0.25 },
          { hex: '#D4FBFF', type: 'ice_blue', weight: 0.2 },
          { hex: '#FFD700', type: 'golden_star', weight: 0.1 },
          { hex: '#FFB6C1', type: 'soft_rose', weight: 0.05 },
        ],
        opacityRange: { min: 0.3, max: 1.0, twinkleVariation: 0.4 },
      },
      particleParams: {
        sizeDistribution: { min: 0.8, max: 2.5, unit: 'px', distribution: 'gaussian' },
        twinkleCycle: { minDuration: 2.5, maxDuration: 6.0, unit: 'seconds', easing: 'sine' },
        movement: { driftSpeed: 0.03, driftAmplitude: 0.5, unit: 'px_per_frame' },
      },
      constellationRules: {
        connectionThreshold: { maxDistance: 130, unit: 'px', maxConnections: 3 },
        lineStyle: { width: 0.8, widthVariation: 0.4, unit: 'px' },
        glowEffect: { intensity: 0.25, blurRadius: 4, color: 'rgba(255, 255, 255, 0.15)' },
      },
      meteorParams: {
        spawnProbability: { chance: 0.006, maxPerSecond: 2, cooldown: 3.0 },
        trajectory: {
          velocity: { min: 10, max: 16, unit: 'px_per_frame' },
          trailLength: { min: 90, max: 140, unit: 'px' },
          angleRange: { min: -35, max: 35, unit: 'degrees', reference: 'horizontal' },
        },
      },
      milkyWayBand: {
        gradient: { inner: '#2d1b4e', middle: '#5d4e75', outer: '#e6e6fa' },
        orientation: { angle: 32, width: 180, unit: 'px' },
        opacity: { base: 0.12, centerIntensity: 0.25 },
      },
    }
  }, [])

  return paramsRef.current
}

// 生成星星数据
export function useGenerateStars(count: number, params: StarParams | null) {
  const starsRef = useRef<Array<{
    id: number
    x: number
    y: number
    size: number
    color: string
    opacity: number
    twinklePhase: number
    twinkleDuration: number
    driftOffset: { x: number; y: number }
    isBright: boolean
  }>>([])

  useEffect(() => {
    if (!params) return

    const { starColorScheme, particleParams } = params
    const stars = []

    for (let i = 0; i < count; i++) {
      // 根据权重选择颜色
      const totalWeight = starColorScheme.palette.reduce((sum, c) => sum + c.weight, 0)
      let random = Math.random() * totalWeight
      let selectedColor = starColorScheme.palette[0].hex
      for (const color of starColorScheme.palette) {
        random -= color.weight
        if (random <= 0) {
          selectedColor = color.hex
          break
        }
      }

      // 高斯分布大小
      const gaussianRandom = () => {
        let u = 0, v = 0
        while (u === 0) u = Math.random()
        while (v === 0) v = Math.random()
        return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v)
      }
      const sizeMean = (particleParams.sizeDistribution.min + particleParams.sizeDistribution.max) / 2
      const sizeStd = (particleParams.sizeDistribution.max - particleParams.sizeDistribution.min) / 4
      const size = Math.max(
        particleParams.sizeDistribution.min,
        Math.min(particleParams.sizeDistribution.max, sizeMean + gaussianRandom() * sizeStd)
      )

      // 是否为亮星（前15个）
      const isBright = i < 15

      stars.push({
        id: i,
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        size: isBright ? size * 2 : size,
        color: selectedColor,
        opacity: starColorScheme.opacityRange.min + Math.random() * (starColorScheme.opacityRange.max - starColorScheme.opacityRange.min),
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleDuration: particleParams.twinkleCycle.minDuration + Math.random() * (particleParams.twinkleCycle.maxDuration - particleParams.twinkleCycle.minDuration),
        driftOffset: { x: 0, y: 0 },
        isBright,
      })
    }

    starsRef.current = stars
  }, [count, params])

  return starsRef.current
}

// 动画循环 hook
export function useAnimationFrame(callback: (timestamp: number) => void) {
  const requestRef = useRef<number>()
  const previousTimeRef = useRef<number>()

  useEffect(() => {
    const animate = (time: number) => {
      if (previousTimeRef.current !== undefined) {
        callback(time)
      }
      previousTimeRef.current = time
      requestRef.current = requestAnimationFrame(animate)
    }

    requestRef.current = requestAnimationFrame(animate)
    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current)
      }
    }
  }, [callback])
}