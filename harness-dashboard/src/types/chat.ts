// ============== 会话类型 ==============

export interface Session {
  key: string
  sessionId: string
  displayName: string
  channel: string
  status: 'running' | 'done' | 'error'
  model: string
  totalTokens: number
  contextTokens: number
  childSessions?: string[]
  updatedAt: number
  startedAt?: number
  endedAt?: number
  type?: 'main' | 'subagent'
}

// ============== 消息类型 ==============

export interface Message {
  id?: string
  role: 'user' | 'assistant'
  content: MessageContent[]
  timestamp?: number
  model?: string
  stopReason?: string
  // 2026-10-27：该条属于「上下文压缩 / 模型 failover 后被重跑的上一回合」的中间碎片，
  // 前端折叠展示（服务端 readTranscript 标记）
  superseded?: boolean
}

export type MessageContent =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> }

// ============== API 响应类型 ==============

export interface SessionsListResponse {
  count: number
  sessions: Session[]
}

export interface SessionsHistoryResponse {
  sessionKey: string
  messages: Message[]
  truncated?: boolean
}

export interface SessionsSendResponse {
  runId: string
  status: string
  sessionKey: string
}