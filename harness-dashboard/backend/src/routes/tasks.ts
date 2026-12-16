/**
 * 后台任务路由
 * 队列状态查看、任务投递
 */

import { FastifyInstance } from 'fastify'
import {
  getQueueStats,
  getRecentJobs,
  enqueueTask,
  enqueueFileProcessing,
  enqueueVectorIndex,
} from '../services/taskQueue.js'

export async function taskRoutes(app: FastifyInstance) {
  // GET /api/tasks/stats - 队列状态统计
  app.get('/api/tasks/stats', {
    schema: {
      tags: ['Tasks'],
      summary: '获取所有队列状态统计',
    },
  }, async (request, reply) => {
    const stats = await getQueueStats()
    return stats
  })

  // GET /api/tasks/:queue - 获取队列最近任务
  app.get('/api/tasks/:queue', {
    schema: {
      tags: ['Tasks'],
      summary: '获取指定队列的最近任务',
      params: {
        type: 'object',
        properties: {
          queue: {
            type: 'string',
            enum: ['file-processing', 'vector-index', 'background-tasks'],
          },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          limit: { type: 'number', default: 10 },
        },
      },
    },
  }, async (request, reply) => {
    const { queue } = request.params as { queue: string }
    const { limit } = request.query as { limit?: number }

    const jobs = await getRecentJobs(queue, limit || 10)
    return jobs
  })

  // POST /api/tasks - 投递通用后台任务
  app.post('/api/tasks', {
    schema: {
      tags: ['Tasks'],
      summary: '投递后台任务',
      body: {
        type: 'object',
        properties: {
          type: { type: 'string', description: '任务类型' },
          data: { type: 'object', description: '任务数据' },
        },
        required: ['type', 'data'],
      },
    },
  }, async (request, reply) => {
    const { type, data } = request.body as { type: string; data: any }

    const job = await enqueueTask(type, data)

    return {
      success: true,
      jobId: job.id,
      type,
      status: 'queued',
    }
  })

  // POST /api/tasks/file - 投递文件处理任务
  app.post('/api/tasks/file', {
    schema: {
      tags: ['Tasks'],
      summary: '投递文件处理任务',
      body: {
        type: 'object',
        properties: {
          filePath: { type: 'string' },
          projectName: { type: 'string' },
          action: { type: 'string', enum: ['parse', 'index', 'thumbnail'] },
        },
        required: ['filePath', 'projectName', 'action'],
      },
    },
  }, async (request, reply) => {
    const body = request.body as {
      filePath: string
      projectName: string
      action: 'parse' | 'index' | 'thumbnail'
    }

    const job = await enqueueFileProcessing(body)

    return {
      success: true,
      jobId: job.id,
      action: body.action,
      status: 'queued',
    }
  })

  // POST /api/tasks/vector - 投递知识库索引任务
  app.post('/api/tasks/vector', {
    schema: {
      tags: ['Tasks'],
      summary: '投递知识库向量化任务',
      body: {
        type: 'object',
        properties: {
          documentId: { type: 'string' },
          content: { type: 'string' },
          title: { type: 'string' },
        },
        required: ['documentId', 'content'],
      },
    },
  }, async (request, reply) => {
    const body = request.body as {
      documentId: string
      content: string
      title?: string
    }

    const job = await enqueueVectorIndex(body)

    return {
      success: true,
      jobId: job.id,
      documentId: body.documentId,
      status: 'queued',
    }
  })
}
