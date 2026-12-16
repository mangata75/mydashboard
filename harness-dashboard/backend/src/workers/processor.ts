/**
 * BullMQ Worker 进程
 * 处理文件解析、知识库索引、通用后台任务
 * 独立进程运行: npm run worker
 */

import { Worker } from 'bullmq'
import { redis } from '../services/redis.js'
import { readFileSync, statSync } from 'fs'
import { extname } from 'path'

console.log('🚀 Harness Dashboard Worker starting...')

// ============== 文件处理 Worker ==============

const fileWorker = new Worker('file-processing', async (job) => {
  const { filePath, projectName, action } = job.data
  console.log(`[FileWorker] Job ${job.id}: ${action} ${filePath}`)

  switch (action) {
    case 'parse':
      return await parseFile(filePath, projectName)
    case 'index':
      return await indexFile(filePath, projectName)
    case 'thumbnail':
      return await generateThumbnail(filePath, projectName)
    default:
      throw new Error(`Unknown action: ${action}`)
  }
}, {
  connection: redis,
  concurrency: 2,
  limiter: {
    max: 10,
    duration: 60000, // 每分钟最多 10 个
  },
})

fileWorker.on('completed', (job) => {
  console.log(`[FileWorker] Job ${job.id} completed`)
})

fileWorker.on('failed', (job, err) => {
  console.error(`[FileWorker] Job ${job?.id} failed:`, err.message)
})

// ============== 知识库索引 Worker ==============

const vectorWorker = new Worker('vector-index', async (job) => {
  const { documentId, content, title } = job.data
  console.log(`[VectorWorker] Indexing document ${documentId} (${title || 'untitled'})`)

  // TODO: 接入 LLM API 生成 embedding
  // const embedding = await generateEmbedding(content)
  // await db.update(documents).set({ embedding }).where(eq(documents.id, documentId))

  // 模拟处理
  await new Promise((resolve) => setTimeout(resolve, 500))

  return { documentId, indexed: true }
}, {
  connection: redis,
  concurrency: 1, // 向量化是 CPU 密集型，限制并发
})

vectorWorker.on('completed', (job) => {
  console.log(`[VectorWorker] Job ${job.id} completed`)
})

vectorWorker.on('failed', (job, err) => {
  console.error(`[VectorWorker] Job ${job?.id} failed:`, err.message)
})

// ============== 通用任务 Worker ==============

const taskWorker = new Worker('background-tasks', async (job) => {
  console.log(`[TaskWorker] Job ${job.id}: ${job.name}`, job.data)

  switch (job.name) {
    case 'cleanup-expired-tokens':
      return await cleanupExpiredTokens()
    case 'sync-sessions':
      return await syncSessions()
    default:
      console.log(`[TaskWorker] Unknown task type: ${job.name}`)
      return { processed: true }
  }
}, {
  connection: redis,
  concurrency: 3,
})

taskWorker.on('completed', (job) => {
  console.log(`[TaskWorker] Job ${job.id} completed`)
})

taskWorker.on('failed', (job, err) => {
  console.error(`[TaskWorker] Job ${job?.id} failed:`, err.message)
})

// ============== 任务实现 ==============

async function parseFile(filePath: string, projectName: string) {
  const stats = statSync(filePath)
  const ext = extname(filePath)
  const content = readFileSync(filePath, 'utf-8')

  return {
    projectName,
    filePath,
    size: stats.size,
    ext,
    lines: content.split('\n').length,
    parsed: true,
  }
}

async function indexFile(filePath: string, projectName: string) {
  const content = readFileSync(filePath, 'utf-8')
  return {
    projectName,
    filePath,
    contentLength: content.length,
    indexed: true,
  }
}

async function generateThumbnail(filePath: string, projectName: string) {
  return {
    projectName,
    filePath,
    thumbnail: true,
  }
}

async function cleanupExpiredTokens() {
  // TODO: 清理过期的 session tokens
  return { cleaned: 0 }
}

async function syncSessions() {
  // TODO: 同步 OpenClaw sessions 到数据库
  return { synced: 0 }
}

// ============== 优雅关闭 ==============

async function shutdown() {
  console.log('Shutting down workers...')
  await Promise.all([
    fileWorker.close(),
    vectorWorker.close(),
    taskWorker.close(),
  ])
  await redis.quit()
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

console.log('✅ Workers ready (file-processing, vector-index, background-tasks)')
