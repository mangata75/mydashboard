import { pgTable, serial, varchar, text, timestamp, jsonb, integer, boolean, uuid, vector } from 'drizzle-orm/pg-core'
import { relations } from 'drizzle-orm'

// ========== 用户表 ==========
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: varchar('username', { length: 100 }).notNull().unique(),
  displayName: varchar('display_name', { length: 200 }),
  passwordHash: text('password_hash'),
  role: varchar('role', { length: 50 }).default('user').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
}))

// ========== 会话表 ==========
export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  key: varchar('key', { length: 255 }).notNull().unique(),
  displayName: varchar('display_name', { length: 200 }),
  channel: varchar('channel', { length: 50 }),
  status: varchar('status', { length: 50 }).default('active').notNull(),
  model: varchar('model', { length: 100 }),
  totalTokens: integer('total_tokens').default(0),
  contextTokens: integer('context_tokens').default(200000),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const sessionsRelations = relations(sessions, ({ many }) => ({
  messages: many(messages),
}))

// ========== 消息表 ==========
export const messages = pgTable('messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id').references(() => sessions.id).notNull(),
  role: varchar('role', { length: 50 }).notNull(),
  content: jsonb('content').notNull(),
  model: varchar('model', { length: 100 }),
  stopReason: varchar('stop_reason', { length: 100 }),
  timestamp: timestamp('timestamp', { withTimezone: true }).defaultNow().notNull(),
})

export const messagesRelations = relations(messages, ({ one }) => ({
  session: one(sessions, { fields: [messages.sessionId], references: [sessions.id] }),
}))

// ========== 项目表 ==========
export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 200 }).notNull().unique(),
  description: text('description'),
  path: text('path').notNull(),
  fileCount: integer('file_count').default(0),
  hasPackageJson: boolean('has_package_json').default(false),
  hasGit: boolean('has_git').default(false),
  isSpecial: boolean('is_special').default(false),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// ========== 文档/知识库表 (支持向量搜索) ==========
export const documents = pgTable('documents', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: integer('project_id').references(() => projects.id),
  title: varchar('title', { length: 500 }),
  content: text('content').notNull(),
  embedding: vector('embedding', { dimensions: 1536 }), // OpenAI text-embedding-3 维度
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// ========== 后台任务表 ==========
export const tasks = pgTable('tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  type: varchar('type', { length: 100 }).notNull(),
  status: varchar('status', { length: 50 }).default('pending').notNull(),
  payload: jsonb('payload'),
  result: jsonb('result'),
  error: text('error'),
  retryCount: integer('retry_count').default(0),
  maxRetries: integer('max_retries').default(3),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// ========== Session Token 表 (认证) ==========
export const sessionTokens = pgTable('session_tokens', {
  id: serial('id').primaryKey(),
  tokenHash: varchar('token_hash', { length: 128 }).notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

// 导出类型
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type Session = typeof sessions.$inferSelect
export type NewSession = typeof sessions.$inferInsert
export type Message = typeof messages.$inferSelect
export type NewMessage = typeof messages.$inferInsert
export type Project = typeof projects.$inferSelect
export type NewProject = typeof projects.$inferInsert
export type Document = typeof documents.$inferSelect
export type NewDocument = typeof documents.$inferInsert
export type Task = typeof tasks.$inferSelect
export type NewTask = typeof tasks.$inferInsert
export type SessionToken = typeof sessionTokens.$inferSelect
