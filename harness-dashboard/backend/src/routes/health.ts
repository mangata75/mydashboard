import { FastifyInstance } from 'fastify'
import { pool } from '../db/index.js'
import { checkRedisHealth } from '../services/redis.js'
import { getGatewayState, getWsServer } from '../services/gateway.js'
import type { HealthCheckResponse } from '../types/index.js'

export async function healthRoutes(app: FastifyInstance) {
  app.get('/health', {
    schema: {
      tags: ['System'],
      summary: '健康检查',
      description: '检查系统各组件健康状态',
      response: {
        200: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['healthy', 'degraded', 'unhealthy'] },
            timestamp: { type: 'string', format: 'date-time' },
            version: { type: 'string' },
            uptime: { type: 'number' },
            services: {
              type: 'object',
              properties: {
                database: { type: 'string', enum: ['connected', 'disconnected'] },
                redis: { type: 'string', enum: ['connected', 'disconnected'] },
                gateway: { type: 'string', enum: ['connected', 'disconnected', 'unknown'] },
                websocket: { type: 'string', enum: ['connected', 'disconnected'] },
              },
            },
          },
        },
      },
    },
  }, async (request, reply) => {
    const dbHealthy = await pool.query('SELECT 1').then(() => true).catch(() => false)
    const redisHealthy = await checkRedisHealth()
    const gatewayStatus = getGatewayState()
    const wsStatus = getWsServer() ? 'connected' : 'disconnected'

    const allHealthy = dbHealthy && redisHealthy && gatewayStatus === 'connected'
    const anyHealthy = dbHealthy || redisHealthy || gatewayStatus === 'connected'

    const overallStatus: HealthCheckResponse['status'] =
      allHealthy ? 'healthy' : anyHealthy ? 'degraded' : 'unhealthy'

    const response = {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      version: '2.0.0',
      uptime: process.uptime(),
      services: {
        database: dbHealthy ? 'connected' : 'disconnected',
        redis: redisHealthy ? 'connected' : 'disconnected',
        gateway: gatewayStatus,
        websocket: wsStatus,
      },
    }

    const statusCode = overallStatus === 'unhealthy' ? 503 : 200
    return reply.status(statusCode).send(response)
  })

  app.get('/', async (request, reply) => {
    return {
      name: 'Harness Dashboard API',
      version: '2.0.0',
      docs: '/docs',
      health: '/health',
    }
  })
}
