import { useRef, useEffect, useCallback } from 'react'

interface AnimationFrameOptions {
  fps?: number // 目帧率，默认 60
}

export function useAnimationFrame(
  callback: (timestamp: number, deltaTime: number) => void,
  options?: AnimationFrameOptions
) {
  const requestRef = useRef<number>(0)
  const previousTimeRef = useRef<number>(0)
  const frameCountRef = useRef<number>(0)

  const animate = useCallback((timestamp: number) => {
    if (previousTimeRef.current === 0) {
      previousTimeRef.current = timestamp
    }

    const deltaTime = timestamp - previousTimeRef.current

    // 帧率控制（默认 60fps）
    const targetInterval = options?.fps ? 1000 / options.fps : 16.67

    if (deltaTime >= targetInterval) {
      callback(timestamp, deltaTime)
      previousTimeRef.current = timestamp
      frameCountRef.current++
    }

    requestRef.current = requestAnimationFrame(animate)
  }, [callback, options?.fps])

  useEffect(() => {
    requestRef.current = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(requestRef.current)
  }, [animate])

  return {
    getFrameCount: () => frameCountRef.current,
  }
}