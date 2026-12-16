import { useRef, useEffect, useState, useCallback } from 'react'
import type { MousePosition } from '@/types/cosmic'

interface ParallaxOptions {
  sensitivity?: number // 视差敏感度，默认 0.02
  centerX?: number
  centerY?: number
}

export function useParallax(options?: ParallaxOptions) {
  const mouseRef = useRef<MousePosition>({ x: 0, y: 0, active: false })
  const [mousePosition, setMousePosition] = useState<MousePosition>({ x: 0, y: 0, active: false })

  const handleMouseMove = useCallback((e: MouseEvent) => {
    const x = e.clientX
    const y = e.clientY
    
    mouseRef.current = { x, y, active: true }
    setMousePosition({ x, y, active: true })
  }, [])

  const handleMouseLeave = useCallback(() => {
    mouseRef.current.active = false
    setMousePosition(prev => ({ ...prev, active: false }))
  }, [])

  useEffect(() => {
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseleave', handleMouseLeave)

    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseleave', handleMouseLeave)
    }
  }, [handleMouseMove, handleMouseLeave])

  // 计算视差偏移
  const calculateParallax = useCallback(
    (distanceFactor: number = 1) => {
      const sensitivity = options?.sensitivity ?? 0.02
      const centerX = options?.centerX ?? window.innerWidth / 2
      const centerY = options?.centerY ?? window.innerHeight / 2

      return {
        x: (mousePosition.x - centerX) * sensitivity * distanceFactor,
        y: (mousePosition.y - centerY) * sensitivity * distanceFactor,
      }
    },
    [mousePosition, options]
  )

  return {
    mousePosition,
    mouseRef,
    calculateParallax,
  }
}