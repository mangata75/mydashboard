import { FastifyInstance } from 'fastify'
import fastifySwagger from '@fastify/swagger'
import fastifySwaggerUi from '@fastify/swagger-ui'

export async function registerSwagger(app: FastifyInstance) {
  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: 'Harness Dashboard API',
        description: 'Harness 框架可视化面板后端 API',
        version: '2.0.0',
      },
      servers: [
        { url: 'http://localhost:51015', description: 'Development' },
      ],
      tags: [
        { name: 'System', description: '系统相关' },
        { name: 'Auth', description: '认证相关' },
        { name: 'Sessions', description: '会话管理' },
        { name: 'Projects', description: '项目管理' },
        { name: 'Files', description: '文件管理' },
        { name: 'Tasks', description: '后台任务' },
      ],
    },
  })

  await app.register(fastifySwaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
    },
  })
}
