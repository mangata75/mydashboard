/**
 * Gateway WebSocket 客户端
 * 
 * 连接 OpenClaw Gateway，实现认证和消息发送
 */

import WebSocket from 'ws'

// 协议常量
const PROTOCOL = {
  MIN_PROTOCOL: 3,
  MAX_PROTOCOL: 3,
  HEARTBEAT_INTERVAL: 30000,
  RECONNECT_INTERVAL: 5000,
  DEFAULT_TIMEOUT: 10000,
}

// 默认客户端信息
const DEFAULT_CLIENT = {
  id: 'openclaw-control-ui',  // 使用 WebUI 相同的 client id
  version: '1.0.0',
  platform: process.platform,
  mode: 'ui',  // 使用 ui 模式
}

export class GatewayClient {
  constructor(config) {
    this.config = {
      url: 'ws://127.0.0.1:12825',
      role: 'operator',
      scopes: ['operator.admin'],
      token: null,
      reconnect: true,
      reconnectInterval: PROTOCOL.RECONNECT_INTERVAL,
      timeout: PROTOCOL.DEFAULT_TIMEOUT,
      ...config,
    }
    
    this.ws = null
    this.state = 'disconnected'
    this.requestId = 0
    this.pendingRequests = new Map()
    this.challengeNonce = null
    this.heartbeatTimer = null
    this.reconnectTimer = null
    this.connectResolve = null
    this.connectReject = null
    this.connectTimeout = null
  }

  getState() {
    return this.state
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.state = 'connecting'
      this.connectResolve = resolve
      this.connectReject = reject
      
      console.log(`[GatewayClient] Connecting to ${this.config.url}...`)
      
      // 设置 Origin header（匹配 allowedOrigins）
      const options = {
        headers: {
          'Origin': 'http://124.223.47.157:12825'
        }
      }
      
      this.ws = new WebSocket(this.config.url, options)
      
      this.ws.on('open', () => {
        console.log('[GatewayClient] WebSocket connected')
        this.state = 'authenticating'
        
        // 设置连接超时
        this.connectTimeout = setTimeout(() => {
          if (this.state !== 'connected') {
            reject(new Error('Connection timeout'))
            this.ws?.close()
          }
        }, this.config.timeout)
      })
      
      this.ws.on('message', (data) => {
        this.handleMessage(data)
      })
      
      this.ws.on('error', (error) => {
        console.error('[GatewayClient] Error:', error.message)
        this.state = 'error'
        if (this.connectReject) {
          this.connectReject(error)
        }
      })
      
      this.ws.on('close', () => {
        console.log('[GatewayClient] Disconnected')
        this.state = 'disconnected'
        this.cleanup()
        
        if (this.config.reconnect) {
          this.scheduleReconnect()
        }
      })
    })
  }

  handleMessage(data) {
    try {
      const msg = JSON.parse(data.toString())
      
      // 处理 challenge
      if (msg.type === 'event' && msg.event === 'connect.challenge') {
        this.handleChallenge(msg.payload)
        return
      }
      
      // 处理 RPC 响应
      if (msg.type === 'res') {
        // 如果是 connect 请求的响应
        if (msg.ok) {
          console.log('[GatewayClient] Authentication successful ✓')
          this.state = 'connected'
          this.startHeartbeat()
          
          if (this.connectTimeout) {
            clearTimeout(this.connectTimeout)
            this.connectTimeout = null
          }
          
          if (this.connectResolve) {
            this.connectResolve()
            this.connectResolve = null
            this.connectReject = null
          }
        }
        
        // 处理其他 pending 请求
        if (msg.id && this.pendingRequests.has(msg.id)) {
          this.handleRPCResponse(msg)
        }
        return
      }
      
      // 处理 chat 事件（旧版 gateway）
      if (msg.type === 'event' && msg.event === 'chat') {
        console.log('[GatewayClient] Received chat event:', msg.payload?.sessionKey?.slice(0, 30), '...')
        if (this.onChatEvent) {
          this.onChatEvent(msg.payload)
        }
        return
      }

      // 处理 session.message 事件（新版 gateway 实时消息推送）
      if (msg.type === 'event' && msg.event === 'session.message') {
        const p = msg.payload || {}
        const msgBody = p.message || {}
        console.log('[GatewayClient] Received session.message:', (p.sessionKey || '').slice(0, 30), 'role:', msgBody.role, 'seq:', p.messageSeq)

        if (this.onChatEvent) {
          this.onChatEvent({
            sessionKey: p.sessionKey,
            messageId: p.messageId || msgBody.id,
            role: msgBody.role,
            content: msgBody.content,
            timestamp: msgBody.timestamp || p.timestamp,
            message: msgBody,
            runId: msgBody.runId || p.runId,
            seq: p.messageSeq,
            stopReason: msgBody.stopReason,
            state: msgBody.state,
          })
        }
        return
      }
      
      // 处理 sessions.changed 事件（会话元数据变化，payload 含 sessionKey + sessionId）
      if (msg.event === 'sessions.changed') {
        if (this.onSessionsChanged && msg.payload) {
          this.onSessionsChanged(msg.payload)
        }
        console.log('[GatewayClient] sessions.changed:', (msg.payload?.sessionKey || '').slice(0, 30), 'phase:', msg.payload?.phase || '')
        return
      }

      // 处理其他事件
      console.log('[GatewayClient] Event:', msg.type, msg.event || '')
      
    } catch (error) {
      console.error('[GatewayClient] Parse error:', error)
    }
  }

  /**
   * 设置 chat 事件处理器
   * @param {function} handler - 处理 chat 事件的回调函数
   */
  setChatEventHandler(handler) {
    this.onChatEvent = handler
    console.log('[GatewayClient] Chat event handler registered')
  }

  /**
   * 设置 sessions.changed 事件处理器（会话元数据变化，携带 sessionId 等）
   * @param {function} handler - (payload) => void
   */
  setSessionsChangedHandler(handler) {
    this.onSessionsChanged = handler
    console.log('[GatewayClient] sessions.changed event handler registered')
  }

  handleChallenge(challenge) {
    console.log('[GatewayClient] Received challenge, nonce:', challenge.nonce.slice(0, 8) + '...')
    this.challengeNonce = challenge.nonce
    
    // 构建 connect 参数
    const connectParams = {
      minProtocol: PROTOCOL.MIN_PROTOCOL,
      maxProtocol: PROTOCOL.MAX_PROTOCOL,
      client: {
        id: DEFAULT_CLIENT.id,
        version: DEFAULT_CLIENT.version,
        platform: DEFAULT_CLIENT.platform,
        mode: DEFAULT_CLIENT.mode,
      },
      caps: [],
      role: this.config.role,
      scopes: this.config.scopes,
      auth: {
        token: this.config.token
      }
    }
    
    // 构建 RPC request frame
    const requestFrame = {
      type: 'req',
      id: `connect_${Date.now()}`,
      method: 'connect',
      params: connectParams,
    }
    
    console.log('[GatewayClient] Sending connect frame')
    this.ws?.send(JSON.stringify(requestFrame))
  }

  async request(method, params) {
    if (this.state !== 'connected') {
      throw new Error('Not connected to Gateway')
    }
    
    const id = `req_${++this.requestId}`
    
    return new Promise((resolve, reject) => {
      const request = { type: 'req', id, method, params }
      
      // 设置超时
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id)
        reject(new Error('Request timeout'))
      }, this.config.timeout)
      
      this.pendingRequests.set(id, { resolve, reject, timeout })
      this.ws?.send(JSON.stringify(request))
    })
  }

  handleRPCResponse(response) {
    const pending = this.pendingRequests.get(response.id)
    if (!pending) return
    
    this.pendingRequests.delete(response.id)
    clearTimeout(pending.timeout)
    
    if (response.error) {
      pending.reject(new Error(response.error.message || JSON.stringify(response.error)))
    } else {
      pending.resolve(response.result || response.payload)
    }
  }

  /**
   * 发送消息到指定会话
   * @param {string} sessionKey - 会话标识（如 agent:main:dashboard 或 agent:main:workspace:<id>）
   * @param {string} message - 消息内容
   */
  async sendMessage(sessionKey, message) {
    const idempotencyKey = `dash-${Date.now()}-${Math.random().toString(36).slice(2)}`
    
    return this.request('chat.send', {
      sessionKey,
      message,
      idempotencyKey,
      deliver: true,
    })
  }

  /**
   * 订阅会话，接收实时消息事件
   * 新版 gateway：sessions.messages.subscribe 订阅 session.message 事件
   */
  async subscribe(sessionKeys) {
    if (!Array.isArray(sessionKeys)) {
      sessionKeys = [sessionKeys]
    }

    console.log('[GatewayClient] Subscribing to sessions:', sessionKeys.map(k => k.slice(0, 30)).join(', '))

    // 订阅 session.message 事件（实时消息推送的核心）
    for (const key of sessionKeys) {
      this.request('sessions.messages.subscribe', { key }).then(res => {
        console.log('[GatewayClient] session.messages.subscribe OK:', key.slice(0, 30), '->', JSON.stringify(res))
      }).catch(err => {
        console.error('[GatewayClient] Failed to subscribe session.messages:', key.slice(0, 30), err.message)
      })
    }

    // 同时订阅会话状态事件（sessions.changed）
    return this.request('sessions.subscribe', {
      sessionKeys,
      events: ['chat', 'status', 'session.message']
    })
  }

  /**
   * 取消订阅会话消息事件
   */
  async unsubscribe(sessionKeys) {
    if (!Array.isArray(sessionKeys)) {
      sessionKeys = [sessionKeys]
    }
    for (const key of sessionKeys) {
      this.request('sessions.messages.unsubscribe', { key }).catch(() => {})
    }
    return this.request('sessions.unsubscribe', {}).catch(() => {})
  }

  startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      if (this.state === 'connected' && this.ws) {
        this.ws.ping()
      }
    }, PROTOCOL.HEARTBEAT_INTERVAL)
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return
    
    console.log(`[GatewayClient] Reconnecting in ${this.config.reconnectInterval}ms...`)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect().catch(() => {})
    }, this.config.reconnectInterval)
  }

  cleanup() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
    
    for (const [id, { reject, timeout }] of this.pendingRequests) {
      clearTimeout(timeout)
      reject(new Error('Connection closed'))
    }
    this.pendingRequests.clear()
  }

  close() {
    this.config.reconnect = false
    this.cleanup()
    
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
  }
}

export default GatewayClient