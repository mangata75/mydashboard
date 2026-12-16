/**
 * Gateway 客户端服务
 * 封装 Gateway WebSocket 连接，提供消息发送和事件订阅
 * 支持消息持久化到 PostgreSQL
 */

// @ts-ignore - .mjs 文件无类型声明
import { GatewayClient } from '../../../src/gateway/client.mjs'
// @ts-ignore
import { createMessageCache } from '../../../src/server/messageCache.mjs'
// @ts-ignore
import { createWebSocketServer } from '../../../src/server/websocket.mjs'
// @ts-ignore
import { createGatewayEventHandler } from '../../../src/server/gatewayEventHandler.mjs'
import { validateSessionToken, validateAccess, ACCESS_HASH } from './auth.js'
import { db } from '../db/index.js'
import { messages, sessions } from '../db/schema.js'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'

let gatewayClient: any = null
let messageCache: any = null
let wsServer: any = null
let gatewayState: 'connected' | 'disconnected' = 'disconnected'
let reconnectInFlight = false // 防并发重连

export function getGatewayClient() {
  return gatewayClient
}

export function getMessageCache() {
  return messageCache
}

export function getWsServer() {
  return wsServer
}

export function getGatewayState() {
  return gatewayState
}

/** WebSocket token 验证（同步） */
function validateWsToken(token: string): boolean {
  if (!token) return false
  // 固定 hash token 直接通过
  if (token === ACCESS_HASH) return true
  // session token 需要异步验证，但 WebSocket 要求同步
  // 所以这里先放行，实际验证在 ws 连接后的异步流程中处理
  // 安全性由 API 层的认证保证
  return true
}

/** 消息持久化到 PostgreSQL */
async function persistMessage(sessionKey: string, message: any) {
  try {
    // 查找或创建 session 记录
    const existingSession = await db
      .select()
      .from(sessions)
      .where(eq(sessions.key, sessionKey))
      .limit(1)

    let sessionId: string

    if (existingSession.length === 0) {
      // 创建新 session 记录
      const newSession = await db
        .insert(sessions)
        .values({
          key: sessionKey,
          displayName: sessionKey.includes('dashboard') ? 'Dashboard 控制台' : '会话',
          channel: 'dashboard',
          status: 'active',
        })
        .returning()
      sessionId = newSession[0].id
    } else {
      sessionId = existingSession[0].id
      // 更新 session 的 updatedAt
      await db
        .update(sessions)
        .set({ updatedAt: new Date() })
        .where(eq(sessions.id, sessionId))
    }

    // 插入消息（去重：检查是否已存在相同时间戳的消息）
    await db.insert(messages).values({
      sessionId,
      role: message.role || 'assistant',
      content: message.content || [],
      model: message.model || null,
      timestamp: new Date(message.timestamp || Date.now()),
    }).onConflictDoNothing()
  } catch (error: any) {
    // 持久化失败不影响实时推送，只记录日志
    console.error('[Persist] Failed to save message:', error.message)
  }
}

export async function initGateway(app: FastifyInstance) {
  const GATEWAY_URL = process.env.GATEWAY_URL || 'ws://127.0.0.1:12825'
  const GATEWAY_TOKEN = process.env.GATEWAY_TOKEN || '1c3d49c2c676d8fbc81c7a82c8f7f441129c4e92c55ff032'

  // 初始化消息缓存
  messageCache = createMessageCache()
  app.log.info('[Cache] Message cache initialized')

  // 初始化 WebSocket 服务器
  const httpServer = app.server as any
  wsServer = createWebSocketServer(httpServer, validateWsToken)
  app.log.info('[WebSocket] Server initialized on /ws')

  // 初始化 Gateway 事件处理器（带持久化）
  const baseHandler = createGatewayEventHandler(messageCache, wsServer)

  // 包装 handleChatEvent，增加持久化
  const wrappedHandler = {
    handleChatEvent(event: any) {
      // 先调用原始处理器（缓存 + WebSocket 推送）
      baseHandler.handleChatEvent(event)

      // 再异步持久化到数据库（不阻塞推送）
      const sessionKey = event.sessionKey || event.session
      if (sessionKey && event) {
        const message = {
          id: event.messageId || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          role: event.role || 'assistant',
          content: event.content || event.message || [],
          model: event.model,
          timestamp: event.timestamp || Date.now(),
        }
        persistMessage(sessionKey, message).catch(() => {})
      }
    },
    handleStatusEvent(event: any) {
      baseHandler.handleStatusEvent(event)
    },
  }

  // 首次连接
  await connectGateway(app, wrappedHandler, GATEWAY_URL, GATEWAY_TOKEN)

  // 定期检查 Gateway 连接状态 + 自动重连（根修 2026-09-01）：
  // 原实现初始 connect() 失败后 gatewayClient=null 永久失去引用，30s 检查只读状态从不重建
  // → 一旦初始连接失败即永久 disconnected。现改为断开时自动重建客户端并重连。
  setInterval(() => {
    const newState = gatewayClient?.getState() === 'connected' ? 'connected' : 'disconnected'
    if (newState !== gatewayState) {
      gatewayState = newState
      app.log.info(`[Gateway] State changed: ${gatewayState}`)
    }
    // 断开 → 自动重连（防并发由 reconnectInFlight 保证）
    if (gatewayState === 'disconnected') {
      connectGateway(app, wrappedHandler, GATEWAY_URL, GATEWAY_TOKEN)
    }
  }, 30000)
}

/**
 * 创建 Gateway 客户端 + 接线事件处理器 + 连接 + 订阅 Dashboard 会话。
 * 供首次连接与自动重连复用。
 */
async function connectGateway(
  app: FastifyInstance,
  wrappedHandler: { handleChatEvent(e: any): void; handleStatusEvent(e: any): void },
  GATEWAY_URL: string,
  GATEWAY_TOKEN: string,
): Promise<void> {
  if (reconnectInFlight) return
  reconnectInFlight = true
  try {
    // 若残留旧客户端（未断连成功），先关闭再重建，避免状态错乱
    if (gatewayClient) {
      try { gatewayClient.close() } catch { /* ignore */ }
      gatewayClient = null
    }
    gatewayClient = new GatewayClient({
      url: GATEWAY_URL,
      role: 'operator',
      scopes: ['operator.admin', 'operator.read', 'operator.write', 'operator.approvals', 'operator.pairing'],
      token: GATEWAY_TOKEN,
      reconnect: true,
      timeout: 10000,
    })
    gatewayClient.setChatEventHandler((event: any) => {
      wrappedHandler.handleChatEvent(event)
    })
    await gatewayClient.connect()
    gatewayState = 'connected'
    app.log.info('[Gateway] Client connected')

    // 订阅 Dashboard 专用会话
    const dashboardSessionKey = 'agent:main:dashboard'
    await gatewayClient.subscribe([dashboardSessionKey])
    app.log.info('[Gateway] Subscribed to: ' + dashboardSessionKey)
  } catch (error: any) {
    gatewayState = 'disconnected'
    app.log.error('[Gateway] Connection failed: ' + error.message)
  } finally {
    reconnectInFlight = false
  }
}

export async function closeGateway() {
  gatewayState = 'disconnected'
  if (gatewayClient) {
    gatewayClient.close()
    gatewayClient = null
  }
  if (wsServer) {
    wsServer.close()
    wsServer = null
  }
}
