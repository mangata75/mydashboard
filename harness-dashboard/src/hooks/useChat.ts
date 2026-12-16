import { useState, useCallback, useEffect, useRef } from 'react'
import type { Message } from '@/types/chat'

const SESSION_KEY = 'agent:main:dashboard'
const SESSION_ID = 'dashboard'

/**
 * 从 URL 提取 token（hash 或 cookie）
 */
function getToken(): string | null {
  // 1. 从 URL path 提取 hash token
  const match = window.location.pathname.match(/^\/([a-f0-9]{64})/)
  if (match) return match[1]

  // 2. 从 cookie 提取
  const cookie = document.cookie
    .split(';')
    .map(c => c.trim())
    .find(c => c.startsWith('session='))
  if (cookie) return cookie.split('=')[1]

  return null
}

/**
 * 获取 API base path（包含 token hash）
 */
function getApiBase(): string {
  const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
  return match ? match[1] + '/api' : '/wb/api'
}

// 获取消息历史
async function fetchMessagesAPI(sessionId: string): Promise<{
  sessionId: string
  messages: Message[]
  truncated: boolean
}> {
  const apiBase = getApiBase()
  const response = await fetch(`${apiBase}/sessions/${sessionId}/messages`, { credentials: 'include' })
  if (!response.ok) throw new Error('Failed to fetch messages')
  return response.json()
}

// 发送消息到会话
async function sendMessageAPI(sessionId: string, message: string): Promise<{ success: boolean; error?: string }> {
  const apiBase = getApiBase()
  const response = await fetch(`${apiBase}/sessions/${sessionId}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
    credentials: 'include',
  })
  if (!response.ok) {
    const data = await response.json()
    throw new Error(data.error || 'Failed to send message')
  }
  return response.json()
}

export function useChat() {
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [wsConnected, setWsConnected] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)
  const reconnectRef = useRef<number>(0)
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // 获取消息历史
  const fetchMessages = useCallback(async (sessionId: string = SESSION_ID) => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchMessagesAPI(sessionId)
      setMessages(data.messages)
    } catch (err) {
      console.error('Failed to fetch messages:', err)
      setError('获取消息历史失败')
    } finally {
      setLoading(false)
    }
  }, [])

  // 发送消息
  const sendMessage = useCallback(async (message: string) => {
    setSending(true)
    setError(null)
    try {
      // 添加用户消息到本地显示
      const userMessage: Message = {
        role: 'user',
        content: [{ type: 'text', text: message }],
        timestamp: Date.now(),
      }
      setMessages((prev) => [...prev, userMessage])

      // 发送到服务器
      await sendMessageAPI(SESSION_ID, message)

      // WS 未连接时，3 秒后轮询刷新
      if (!wsConnected) {
        setTimeout(() => fetchMessages(SESSION_ID), 3000)
        setTimeout(() => fetchMessages(SESSION_ID), 8000)
      }
    } catch (err) {
      console.error('Failed to send message:', err)
      setError('发送消息失败')
    } finally {
      setSending(false)
    }
  }, [fetchMessages, wsConnected])

  // 刷新当前会话
  const refreshCurrentSession = useCallback(() => {
    fetchMessages(SESSION_ID)
  }, [fetchMessages])

  // ===== WebSocket 实时连接 =====
  const connectWs = useCallback(() => {
    const token = getToken()
    if (!token) return

    // 关闭旧连接
    if (wsRef.current) {
      wsRef.current.close()
      wsRef.current = null
    }

    const wsUrl = `ws://${window.location.host}/wb/ws?token=${token}`
    console.log('[useChat] Connecting WebSocket:', wsUrl.slice(0, 50) + '...')

    try {
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        console.log('[useChat] WebSocket connected')
        setWsConnected(true)
        reconnectRef.current = 0

        // 订阅 Dashboard 会话
        ws.send(JSON.stringify({
          type: 'subscribe',
          sessionKey: SESSION_KEY,
        }))
      }

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)

          if (msg.type === 'chat') {
            // 收到实时消息
            const data = msg.data || {}
            const message: Message = {
              role: data.role || 'assistant',
              content: data.content || [{ type: 'text', text: '' }],
              timestamp: data.timestamp || Date.now(),
            }

            // 去掉"等待回复"提示消息
            setMessages((prev) => {
              const filtered = prev.filter(
                m => !(m.role === 'assistant' && m.content?.[0]?.type === 'text' && (m.content[0] as any).text === '✅ 消息已发送，等待回复...')
              )
              return [...filtered, message]
            })
          } else if (msg.type === 'status' && msg.data?.subscribed) {
            console.log('[useChat] Subscribed to:', msg.data.sessionKey?.slice(0, 30))
          }
        } catch {
          console.error('[useChat] WS parse error')
        }
      }

      ws.onerror = () => {
        console.error('[useChat] WS error')
      }

      ws.onclose = (event) => {
        console.log('[useChat] WS closed:', event.code)
        wsRef.current = null
        setWsConnected(false)

        // 自动重连（最多 5 次）
        if (event.code !== 1000 && reconnectRef.current < 5) {
          reconnectRef.current++
          setTimeout(() => connectWs(), 5000)
        } else if (reconnectRef.current >= 5) {
          // 降级到轮询
          console.log('[useChat] Max reconnect, falling back to polling')
          startPolling()
        }
      }
    } catch {
      console.error('[useChat] WS connection failed')
    }
  }, [])

  // 轮询降级
  const startPolling = useCallback(() => {
    if (pollingRef.current) clearInterval(pollingRef.current)
    pollingRef.current = setInterval(() => {
      if (!document.hidden) {
        fetchMessages(SESSION_ID)
      }
    }, 10000)
  }, [fetchMessages])

  // 初始化
  useEffect(() => {
    // 加载历史消息
    fetchMessages(SESSION_ID)
    // 连接 WebSocket
    connectWs()

    return () => {
      if (wsRef.current) {
        wsRef.current.close(1000, 'unmount')
        wsRef.current = null
      }
      if (pollingRef.current) {
        clearInterval(pollingRef.current)
        pollingRef.current = null
      }
    }
  }, [fetchMessages, connectWs])

  return {
    currentSessionId: SESSION_ID,
    messages,
    loading,
    sending,
    error,
    wsConnected,
    sendMessage,
    refreshCurrentSession,
  }
}
