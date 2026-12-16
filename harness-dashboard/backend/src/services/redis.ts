import Redis from 'ioredis'

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379'

// BullMQ 要求 maxRetriesPerRequest = null
// @ts-ignore - ioredis default export 类型问题
export const redis = new Redis(REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
})

export async function checkRedisHealth(): Promise<boolean> {
  try {
    await redis.ping()
    return true
  } catch {
    return false
  }
}

export async function closeRedis(): Promise<void> {
  await redis.quit()
}
