/**
 * 任务队列管理
 * 基于 BullMQ + Redis，支持后台任务投递和执行
 */

import { Queue, QueueEvents } from 'bullmq'
import { redis } from './redis.js'

// ============== 队列定义 ==============

/** 文件处理队列 - 文件上传后的解析、索引 */
export const fileProcessingQueue = new Queue('file-processing', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: 50,
    removeOnFail: 20,
  },
})

/** 知识库索引队列 - 文档向量化 */
export const vectorIndexQueue = new Queue('vector-index', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 10000 },
    removeOnComplete: 50,
    removeOnFail: 20,
  },
})

/** 通用后台任务队列 */
export const taskQueue = new Queue('background-tasks', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 3000 },
    removeOnComplete: 100,
    removeOnFail: 50,
  },
})

// ============== 便捷方法 ==============

/** 投递文件处理任务 */
export async function enqueueFileProcessing(data: {
  filePath: string
  projectName: string
  action: 'parse' | 'index' | 'thumbnail'
}) {
  return taskQueue.add('file-processing', data, {
    jobId: `file-${data.projectName}-${Date.now()}`,
  })
}

/** 投递知识库索引任务 */
export async function enqueueVectorIndex(data: {
  documentId: string
  content: string
  title?: string
}) {
  return vectorIndexQueue.add('index-document', data, {
    jobId: `vec-${data.documentId}`,
  })
}

/** 投递通用后台任务 */
export async function enqueueTask(type: string, data: any) {
  return taskQueue.add(type, data, {
    jobId: `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  })
}

/** 获取队列状态统计 */
export async function getQueueStats() {
  const [fileStats, vectorStats, taskStats] = await Promise.all([
    fileProcessingQueue.getJobCounts(),
    vectorIndexQueue.getJobCounts(),
    taskQueue.getJobCounts(),
  ])

  return {
    'file-processing': fileStats,
    'vector-index': vectorStats,
    'background-tasks': taskStats,
  }
}

/** 获取队列最近任务 */
export async function getRecentJobs(queueName: string, limit = 10) {
  const queueMap: Record<string, Queue> = {
    'file-processing': fileProcessingQueue,
    'vector-index': vectorIndexQueue,
    'background-tasks': taskQueue,
  }

  const queue = queueMap[queueName]
  if (!queue) return []

  const [completed, failed, active, waiting] = await Promise.all([
    queue.getCompleted(limit),
    queue.getFailed(limit),
    queue.getActive(limit),
    queue.getWaiting(limit),
  ])

  return {
    completed: completed.map(formatJob),
    failed: failed.map(formatJob),
    active: active.map(formatJob),
    waiting: waiting.map(formatJob),
  }
}

function formatJob(job: any) {
  return {
    id: job.id,
    name: job.name,
    data: job.data,
    progress: job.progress,
    attemptsMade: job.attemptsMade,
    timestamp: job.timestamp,
    finishedOn: job.finishedOn,
    failedReason: job.failedReason,
  }
}
