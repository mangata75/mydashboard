import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  ACCESS_HASH,
  validateAccess,
  validateSessionToken,
  createSessionToken,
} from '../services/auth.js'

const loginSchema = z.object({
  token: z.string().min(1),
})

export async function authRoutes(app: FastifyInstance) {
  // POST /api/auth/login
  app.post('/api/auth/login', {
    schema: {
      tags: ['Auth'],
      summary: '用户登录',
      description: '使用固定 Token 或 Session Token 登录',
      body: {
        type: 'object',
        properties: {
          token: { type: 'string', description: 'Access Token' },
        },
        required: ['token'],
      },
      response: {
        200: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            sessionToken: { type: 'string' },
            expiresAt: { type: 'number' },
          },
        },
        401: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            error: { type: 'string' },
          },
        },
      },
    },
  }, async (request, reply) => {
    const body = loginSchema.parse(request.body)
    const { token } = body

    // 验证固定 token
    if (!validateAccess(token)) {
      return reply.status(401).send({
        success: false,
        error: 'Token 无效',
      })
    }

    const sessionToken = await createSessionToken()

    return {
      success: true,
      sessionToken,
      expiresAt: Date.now() + 86400000,
    }
  })

  // POST /api/auth/generate
  app.post('/api/auth/generate', {
    schema: {
      tags: ['Auth'],
      summary: '生成 Session Token（需要固定 Token 认证）',
      headers: {
        type: 'object',
        properties: {
          authorization: { type: 'string' },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            sessionToken: { type: 'string' },
            expiresAt: { type: 'number' },
          },
        },
      },
    },
  }, async (request, reply) => {
    const authHeader = request.headers.authorization?.replace('Bearer ', '')

    if (authHeader !== ACCESS_HASH) {
      return reply.status(401).send({
        success: false,
        error: '需要固定 Token 认证',
      })
    }

    const sessionToken = await createSessionToken()

    return {
      success: true,
      sessionToken,
      expiresAt: Date.now() + 86400000,
    }
  })

  // GET /api/auth/verify
  app.get('/api/auth/verify', {
    schema: {
      tags: ['Auth'],
      summary: '验证 Session Token',
      querystring: {
        type: 'object',
        properties: {
          token: { type: 'string' },
        },
        required: ['token'],
      },
    },
  }, async (request, reply) => {
    const { token } = request.query as { token: string }
    const valid = await validateSessionToken(token)

    return {
      valid,
      token: token.slice(0, 16) + '...',
    }
  })
}
