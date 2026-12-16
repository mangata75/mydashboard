/**
 * WebSocketServer - WebSocket 服务器
 * 
 * 管理客户端连接，推送实时消息
 */

import { WebSocketServer } from 'ws'

const HEARTBEAT_INTERVAL = 30000 // 30 秒
const CONNECTION_TIMEOUT = 60000 // 60 秒超时

export function createWebSocketServer(httpServer, validateToken) {
  const clients = new Map() // clientId -> { ws, sessionKeys, userId, lastPing }
  let clientIdCounter = 0

  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    // 验证客户端 origin
    verifyClient: (info, cb) => {
      const origin = info.req.headers.origin
      const allowedOrigins = [
        'http://124.223.47.157:51015',
        'http://localhost:51015',
        'http://localhost:5173', // Vite dev server
        undefined // 允许无 origin（直接 WebSocket 连接）
      ]
      
      if (allowedOrigins.includes(origin)) {
        cb(true)
      } else {
        console.log('[WebSocketServer] Rejected origin:', origin)
        cb(true) // 暂时允许所有 origin
      }
    }
  })

  /**
   * 验证用户权限
   */
  function canSubscribe(userId, sessionKey) {
    // 基本验证：sessionKey 格式正确
    if (!sessionKey || !sessionKey.startsWith('agent:')) {
      return false
    }
    
    // TODO: 更严格的权限检查
    // 目前允许所有已认证用户订阅
    return true
  }

  /**
   * 生成客户端 ID
   */
  function generateClientId() {
    return `client_${++clientIdCounter}_${Date.now().toString(36)}`
  }

  /**
   * 发送消息到客户端
   */
  function sendToClient(ws, message) {
    if (ws.readyState === 1) { // WebSocket.OPEN
      try {
        ws.send(JSON.stringify(message))
      } catch (error) {
        console.error('[WebSocketServer] Send error:', error.message)
      }
    }
  }

  /**
   * 广播消息到订阅了指定会话的所有客户端
   */
  function broadcastToSession(sessionKey, message) {
    let sentCount = 0
    
    for (const [clientId, client] of clients) {
      if (client.sessionKeys.has(sessionKey)) {
        // 直接发送 message 本体（gatewayEventHandler 已构造好 {type:'chat', ...} 结构），
        // 不再包一层 data，避免前端 handleChatEvent 读不到 role/content/runId 等字段
        sendToClient(client.ws, {
          ...message,
          sessionKey,
          timestamp: Date.now()
        })
        sentCount++
      }
    }
    
    console.log('[WebSocketServer] Broadcast to session:', sessionKey.slice(0, 30), '...', 'sent to', sentCount, 'clients')
    return sentCount
  }

  /**
   * 心跳检测
   */
  function startHeartbeat(ws, clientId) {
    ws.isAlive = true
    
    ws.on('pong', () => {
      ws.isAlive = true
      const client = clients.get(clientId)
      if (client) {
        client.lastPing = Date.now()
      }
    })
    
    const heartbeatInterval = setInterval(() => {
      if (ws.readyState === 1) {
        if (ws.isAlive === false) {
          console.log('[WebSocketServer] Client timeout:', clientId)
          ws.terminate()
          clearInterval(heartbeatInterval)
          return
        }
        
        ws.isAlive = false
        ws.ping()
      } else {
        clearInterval(heartbeatInterval)
      }
    }, HEARTBEAT_INTERVAL)
  }

  /**
   * 处理新连接
   */
  wss.on('connection', (ws, req) => {
    // 从 query 参数提取 token
    const url = req.url || ''
    const tokenMatch = url.match(/[?&]token=([a-f0-9]+)/)
    const token = tokenMatch ? tokenMatch[1] : null

    // 验证 token
    if (!token || !validateToken(token)) {
      console.log('[WebSocketServer] Unauthorized connection attempt')
      sendToClient(ws, {
        type: 'error',
        data: { code: 'UNAUTHORIZED', message: 'Token 无效或已过期' }
      })
      ws.close(1008, 'Unauthorized')
      return
    }

    // 注册客户端
    const clientId = generateClientId()
    clients.set(clientId, {
      ws,
      sessionKeys: new Set(),
      userId: 'default', // TODO: 从 token 解析 userId
      connectedAt: Date.now(),
      lastPing: Date.now()
    })

    console.log('[WebSocketServer] Client connected:', clientId)
    
    // 发送确认
    sendToClient(ws, {
      type: 'status',
      data: {
        connection: 'connected',
        clientId,
        timestamp: Date.now()
      }
    })

    // 启动心跳
    startHeartbeat(ws, clientId)

    // 处理消息
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString())
        handleClientMessage(clientId, msg)
      } catch (error) {
        console.error('[WebSocketServer] Message parse error:', error.message)
        sendToClient(ws, {
          type: 'error',
          data: { code: 'PARSE_ERROR', message: '消息格式错误' }
        })
      }
    })

    // 处理关闭
    ws.on('close', () => {
      console.log('[WebSocketServer] Client disconnected:', clientId)
      clients.delete(clientId)
    })

    // 处理错误
    ws.on('error', (error) => {
      console.error('[WebSocketServer] Client error:', clientId, error.message)
      clients.delete(clientId)
    })
  })

  /**
   * 处理客户端消息
   */
  function handleClientMessage(clientId, msg) {
    const client = clients.get(clientId)
    if (!client) return

    switch (msg.type) {
      case 'subscribe':
        // 订阅会话
        if (canSubscribe(client.userId, msg.sessionKey)) {
          client.sessionKeys.add(msg.sessionKey)
          console.log('[WebSocketServer] Client', clientId, 'subscribed to:', msg.sessionKey.slice(0, 30), '...')
          sendToClient(client.ws, {
            type: 'status',
            data: {
              subscribed: true,
              sessionKey: msg.sessionKey,
              subscribedSessions: Array.from(client.sessionKeys)
            }
          })
        } else {
          sendToClient(client.ws, {
            type: 'error',
            data: { code: 'FORBIDDEN', message: '无权限订阅此会话' }
          })
        }
        break

      case 'unsubscribe':
        // 取消订阅
        client.sessionKeys.delete(msg.sessionKey)
        console.log('[WebSocketServer] Client', clientId, 'unsubscribed from:', msg.sessionKey.slice(0, 30), '...')
        sendToClient(client.ws, {
          type: 'status',
          data: {
            subscribed: false,
            sessionKey: msg.sessionKey,
            subscribedSessions: Array.from(client.sessionKeys)
          }
        })
        break

      case 'ping':
        // 客户端主动 ping
        sendToClient(client.ws, { type: 'pong', timestamp: Date.now() })
        break

      default:
        console.log('[WebSocketServer] Unknown message type:', msg.type)
    }
  }

  /**
   * 定期清理超时客户端
   */
  const cleanupInterval = setInterval(() => {
    const now = Date.now()
    
    for (const [clientId, client] of clients) {
      if (now - client.lastPing > CONNECTION_TIMEOUT) {
        console.log('[WebSocketServer] Cleaning up stale client:', clientId)
        client.ws.terminate()
        clients.delete(clientId)
      }
    }
    
    // 打印统计
    if (clients.size > 0) {
      console.log('[WebSocketServer] Active clients:', clients.size)
    }
  }, HEARTBEAT_INTERVAL)

  console.log('[WebSocketServer] Initialized on path /ws')

  return {
    wss,
    
    /**
     * 广播消息到指定会话的所有订阅者
     */
    broadcastToSession,
    
    /**
     * 发送消息到指定客户端
     */
    sendToClient(clientId, message) {
      const client = clients.get(clientId)
      if (client) {
        sendToClient(client.ws, message)
      }
    },
    
    /**
     * 全局广播（工作流进度等不限于单会话的事件）
     */
    broadcastToAll(message) {
      let sentCount = 0
      for (const [clientId, client] of clients) {
        sendToClient(client.ws, {
          ...message,
          timestamp: Date.now()
        })
        sentCount++
      }
      if (sentCount > 0) {
        console.log('[WebSocketServer] Broadcast to all:', sentCount, 'clients')
      }
      return sentCount
    },

    /**
     * 获取客户端数量
     */
    getClientCount() {
      return clients.size
    },
    
    /**
     * 获取订阅指定会话的客户端数量
     */
    getSubscriberCount(sessionKey) {
      let count = 0
      for (const client of clients.values()) {
        if (client.sessionKeys.has(sessionKey)) {
          count++
        }
      }
      return count
    },
    
    /**
     * 获取所有客户端信息
     */
    getClients() {
      const result = []
      for (const [clientId, client] of clients) {
        result.push({
          clientId,
          sessionKeys: Array.from(client.sessionKeys),
          connectedAt: client.connectedAt,
          lastPing: client.lastPing
        })
      }
      return result
    },
    
    /**
     * 关闭服务器
     */
    close() {
      clearInterval(cleanupInterval)
      wss.close()
    }
  }
}

export default createWebSocketServer