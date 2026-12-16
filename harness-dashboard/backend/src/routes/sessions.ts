/**
 * 会话相关路由
 * 迁移自 server.mjs
 */

import { FastifyInstance } from 'fastify'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import {
  SESSIONS_DIR,
  readTranscript,
  getSessionsFromJson,
  loadDashboardHistory,
} from '../services/filesystem.js'
import { getGatewayClient } from '../services/gateway.js'

export async function sessionRoutes(app: FastifyInstance) {
  // GET /api/sessions - 获取会话列表
  app.get('/api/sessions', {
    schema: {
      tags: ['Sessions'],
      summary: '获取会话列表',
      response: {
        200: {
          type: 'object',
          properties: {
            count: { type: 'number' },
            sessions: { type: 'array' },
          },
        },
      },
    },
  }, async (request, reply) => {
    const sessions = getSessionsFromJson()
    return { count: sessions.length, sessions }
  })

  // GET /api/sessions/:id/messages - 获取消息历史
  app.get('/api/sessions/:id/messages', {
    schema: {
      tags: ['Sessions'],
      summary: '获取会话消息历史',
      params: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '会话 ID 或 "dashboard" 或 "main"' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            messages: { type: 'array' },
            truncated: { type: 'boolean' },
          },
        },
      },
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string }

    // 从 sessions.json 获取正确的 sessionId
    const sessionsJsonPath = join(SESSIONS_DIR, 'sessions.json')
    let sessionId: string | null = null

    try {
      if (existsSync(sessionsJsonPath)) {
        const sessionsData = JSON.parse(
          readFileSync(sessionsJsonPath, 'utf-8')
        )
        const dashboardSession = sessionsData['agent:main:dashboard']
        if (dashboardSession) {
          sessionId = dashboardSession.sessionId
        }
      }
    } catch (e: any) {
      app.log.error('[Messages] Error reading sessions.json: ' + e.message)
    }

    if (!sessionId) {
      return {
        sessionId: null,
        messages: [],
        truncated: false,
        error: 'Dashboard 会话未初始化',
      }
    }

    const transcriptPath = join(SESSIONS_DIR, `${sessionId}.jsonl`)

    if (!existsSync(transcriptPath)) {
      return {
        sessionId,
        messages: [],
        truncated: false,
        error: '会话文件不存在',
      }
    }

    const messages = readTranscript(transcriptPath)

    // 合并 .reset 文件中的历史消息
    const historyMessages = loadDashboardHistory()
    messages.push(...historyMessages)

    return {
      sessionId,
      messages: messages.slice(-100),
      truncated: messages.length > 100,
    }
  })

  // POST /api/sessions/:id/send - 发送消息
  app.post('/api/sessions/:id/send', {
    schema: {
      tags: ['Sessions'],
      summary: '发送消息到会话（通过 Gateway）',
      params: {
        type: 'object',
        properties: {
          id: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        properties: {
          message: { type: 'string' },
        },
        required: ['message'],
      },
      response: {
        200: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            runId: { type: 'string' },
            status: { type: 'string' },
          },
        },
        500: {
          type: 'object',
          properties: {
            error: { type: 'string' },
          },
        },
      },
    },
  }, async (request, reply) => {
    const { message } = request.body as { message: string }

    const client = getGatewayClient()
    if (!client) {
      return reply.status(503).send({ error: 'Gateway 未连接' })
    }

    try {
      // Dashboard 始终使用专用会话
      const sessionKey = 'agent:main:dashboard'
      app.log.info('[Send] sessionKey: ' + sessionKey + ', message: ' + message.slice(0, 50))

      const result = await client.sendMessage(sessionKey, message)

      app.log.info('[Send] Message sent, runId: ' + result.runId)

      return { success: true, runId: result.runId, status: result.status }
    } catch (error: any) {
      app.log.error('[Send] Error: ' + error.message)
      return reply.status(500).send({ error: error.message })
    }
  })

  // POST /api/sessions/:id/stop - 停止生成（2026-10-27 C 档）
  // 转发 Gateway sessions.abort（scope: operator.write）
  app.post('/api/sessions/:id/stop', async (request, reply) => {
    const client = getGatewayClient()
    if (!client) {
      return reply.status(503).send({ error: 'Gateway 未连接' })
    }

    const params = request.params as { id: string }
    const body = (request.body || {}) as { sessionKey?: string }
    const rawKey = body.sessionKey || params.id
    const sessionKey = !rawKey || rawKey === 'dashboard' ? 'agent:main:dashboard' : rawKey

    try {
      const result = await client.request('sessions.abort', { key: sessionKey })
      app.log.info('[Stop] aborted: ' + sessionKey)
      return { success: true, result }
    } catch (error: any) {
      app.log.error('[Stop] Error: ' + error.message)
      return reply.status(500).send({ error: error.message })
    }
  })
}
