/**
 * Harness Dashboard WebSocket SPI
 * 连接 OpenClaw Gateway，实现消息发送功能
 */

import WebSocket from 'ws'

const GATEWAY_URL = 'ws://127.0.0.1:12825'
const GATEWAY_PORT = 12825

export class GatewaySPI {
  constructor() {
    this.ws = null
    this.connected = false
    this.requestId = 0
    this.pendingRequests = new Map()
    this.onMessage = null
  }

  // 连接 Gateway
  connect() {
    return new Promise((resolve, reject) => {
      console.log(`[SPI] Connecting to Gateway at ${GATEWAY_URL}...`)
      
      this.ws = new WebSocket(GATEWAY_URL)
      
      this.ws.on('open', () => {
        console.log('[SPI] Connected to Gateway')
        this.connected = true
        resolve()
      })
      
      this.ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString())
          this.handleMessage(msg)
        } catch (e) {
          console.error('[SPI] Failed to parse message:', e)
        }
      })
      
      this.ws.on('error', (error) => {
        console.error('[SPI] WebSocket error:', error)
        this.connected = false
        reject(error)
      })
      
      this.ws.on('close', () => {
        console.log('[SPI] Disconnected from Gateway')
        this.connected = false
      })
    })
  }

  // 处理接收到的消息
  handleMessage(msg) {
    // 如果是响应，调用对应的 pending request
    if (msg.id && this.pendingRequests.has(msg.id)) {
      const { resolve, reject } = this.pendingRequests.get(msg.id)
      this.pendingRequests.delete(msg.id)
      
      if (msg.error) {
        reject(new Error(msg.error))
      } else {
        resolve(msg.result)
      }
    }
    
    // 调用外部消息处理器
    if (this.onMessage) {
      this.onMessage(msg)
    }
  }

  // 发送请求
  async request(method, params = {}) {
    if (!this.connected || !this.ws) {
      throw new Error('Not connected to Gateway')
    }
    
    const id = `req_${++this.requestId}`
    
    return new Promise((resolve, reject) => {
      const msg = { id, method, params }
      
      this.pendingRequests.set(id, { resolve, reject })
      this.ws.send(JSON.stringify(msg))
      
      // 10秒超时
      setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id)
          reject(new Error('Request timeout'))
        }
      }, 10000)
    })
  }

  // 发送消息到会话
  async sendMessage(sessionKey, message) {
    return this.request('session.send', { sessionKey, message })
  }

  // 获取会话列表
  async listSessions() {
    return this.request('sessions.list')
  }

  // 获取会话历史
  async getSessionHistory(sessionKey, limit = 100) {
    return this.request('sessions.history', { sessionKey, limit })
  }

  // 关闭连接
  close() {
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    this.connected = false
  }
}

export default GatewaySPI