import { createHash, randomBytes } from 'crypto'
import { db } from '../db/index.js'
import { sessionTokens } from '../db/schema.js'
import { eq, gt } from 'drizzle-orm'

// 基础 token（与 Gateway 共享）
const BASE_TOKEN = process.env.GATEWAY_TOKEN || '1c3d49c2c676d8fbc81c7a82c8f7f441129c4e92c55ff032'
const ACCESS_SALT = process.env.ACCESS_SALT || 'harness-dashboard-2026'

// 生成访问 hash（token + salt）
export const ACCESS_HASH = createHash('sha256').update(BASE_TOKEN + ACCESS_SALT).digest('hex')

export function generateSessionToken(): string {
  const raw = randomBytes(32).toString('hex')
  return createHash('sha256').update(raw + Date.now()).digest('hex')
}

export async function createSessionToken(): Promise<string> {
  const token = generateSessionToken()
  const expiresAt = new Date(Date.now() + 86400000) // 24h

  await db.insert(sessionTokens).values({
    tokenHash: token,
    expiresAt,
  })

  return token
}

export async function validateSessionToken(token: string): Promise<boolean> {
  const result = await db
    .select()
    .from(sessionTokens)
    .where(eq(sessionTokens.tokenHash, token))
    .limit(1)

  if (result.length === 0) return false

  const session = result[0]
  if (new Date() > session.expiresAt) {
    // 过期，删除
    await db.delete(sessionTokens).where(eq(sessionTokens.id, session.id))
    return false
  }

  return true
}

export function validateAccess(token: string): boolean {
  if (!token) return false
  if (token === ACCESS_HASH) return true
  return false
}

// 清理过期 token
export async function cleanupExpiredTokens(): Promise<number> {
  const result = await db
    .delete(sessionTokens)
    .where(gt(sessionTokens.expiresAt, new Date()))

  return result.rowCount || 0
}
