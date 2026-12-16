/**
 * useAutoScroll - 自动滚动 hook
 * 
 * 新消息到达时自动滚动到底部
 * 用户向上滚动时暂停自动滚动
 */

import { useState, useEffect, useCallback, useRef } from 'react'

interface UseAutoScrollOptions {
  /** 滚动行为 */
  behavior?: 'smooth' | 'auto'
  /** 底部偏移阈值（px） */
  threshold?: number
  /** 是否启用 */
  enabled?: boolean
}

interface UseAutoScrollReturn {
  /** 是否在底部 */
  isAtBottom: boolean
  /** 是否显示滚动按钮 */
  showScrollButton: boolean
  /** 滚动到底部 */
  scrollToBottom: () => void
  /** 容器 ref */
  containerRef: React.RefObject<HTMLDivElement>
  /** 消息变化时触发滚动 */
  onMessagesChange: () => void
}

export function useAutoScroll(options: UseAutoScrollOptions = {}): UseAutoScrollReturn {
  const { behavior = 'smooth', threshold = 100, enabled = true } = options
  
  const containerRef = useRef<HTMLDivElement>(null)
  const [isAtBottom, setIsAtBottom] = useState(true)
  const [showScrollButton, setShowScrollButton] = useState(false)
  const isUserScrolling = useRef(false)

  /**
   * 检查是否在底部
   */
  const checkIsAtBottom = useCallback(() => {
    const container = containerRef.current
    if (!container) return true

    const { scrollTop, scrollHeight, clientHeight } = container
    const atBottom = scrollHeight - scrollTop - clientHeight < threshold
    
    return atBottom
  }, [threshold])

  /**
   * 滚动到底部
   */
  const scrollToBottom = useCallback(() => {
    const container = containerRef.current
    if (!container) return

    container.scrollTo({
      top: container.scrollHeight,
      behavior
    })
    
    setIsAtBottom(true)
    setShowScrollButton(false)
    isUserScrolling.current = false
  }, [behavior])

  /**
   * 处理滚动事件
   */
  useEffect(() => {
    const container = containerRef.current
    if (!container || !enabled) return

    const handleScroll = () => {
      const atBottom = checkIsAtBottom()
      setIsAtBottom(atBottom)
      
      // 用户向上滚动
      if (!atBottom) {
        isUserScrolling.current = true
        setShowScrollButton(true)
      }
      
      // 用户滚动到底部
      if (atBottom && isUserScrolling.current) {
        isUserScrolling.current = false
        setShowScrollButton(false)
      }
    }

    container.addEventListener('scroll', handleScroll, { passive: true })
    
    return () => {
      container.removeEventListener('scroll', handleScroll)
    }
  }, [enabled, checkIsAtBottom])

  /**
   * 消息变化时触发滚动
   */
  const onMessagesChange = useCallback(() => {
    // 只有不在用户滚动状态时才自动滚动
    if (!isUserScrolling.current && enabled) {
      scrollToBottom()
    }
  }, [enabled, scrollToBottom])

  return {
    isAtBottom,
    showScrollButton,
    scrollToBottom,
    containerRef,
    onMessagesChange
  }
}

export default useAutoScroll