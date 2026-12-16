/**
 * chatStore - 工作区感知的聊天状态管理
 *
 * 支持三种会话：
 * - dashboard（默认，无工作空间）
 * - workspace:<id>（工作空间会话）
 * - session:<sessionKey>（任意历史会话，G5 支持继续对话）
 *
 * 流式展示（req 6）：Gateway 发送增量 chat 事件（含 runId/seq/state/stopReason），
 * 前端直接处理这些事件实时更新 assistant 消息，无需等待静默检测。
 */

import { create } from 'zustand'
import type { Message, MessageContent } from '@/types/chat'

type SessionType = 'dashboard' | `workspace:${string}` | `session:${string}`

interface ChatStore {
  // 状态
  sessionType: SessionType
  workspaceId: string | null
  sessionKey: string
  sessionName: string
  messages: Message[]
  loading: boolean
  sending: boolean
  error: string | null
  wsConnected: boolean

  // 操作
  switchSession: (workspaceId: string | null) => void
  switchToSession: (sessionKey: string, name?: string) => void
  sendMessage: (text: string, opts?: { skills?: string[]; expertPack?: string; expertMode?: string; spaceName?: string; workflow?: string }) => Promise<void>
  /** 停止当前生成（转发 Gateway sessions.abort，2026-10-27 C 档） */
  stopGeneration: () => Promise<void>
  refreshMessages: () => Promise<void>
  setWsConnected: (connected: boolean) => void
  setSending: (sending: boolean) => void
  /** 真实切换 OpenClaw 会话模式（注入 /mode 命令，2026-09-29 方案A） */
  sendModeCommand: (mode: 'plan' | 'qa') => Promise<void>
  appendMessage: (msg: Message) => void
  /** 流式更新：处理 WebSocket chat 事件，实时更新 assistant 消息 */
  handleChatEvent: (payload: any) => void
}

// ===== Token & API helpers =====

function getToken(): string | null {
  const match = window.location.pathname.match(/^\/([a-f0-9]{64})/)
  if (match) return match[1]
  const cookie = document.cookie.split(';').map(c => c.trim()).find(c => c.startsWith('session='))
  return cookie ? cookie.split('=')[1] : null
}

export function getApiBase(): string {
  const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
  return match ? match[1] + '/api' : '/wb/api'
}

function getSessionKey(workspaceId: string | null): string {
  return workspaceId ? `agent:main:workspace:${workspaceId}` : 'agent:main:dashboard'
}

// ===== 流式追踪变量 =====

// 流式消息的临时 ID（用于在 messages 数组中定位并更新）
let streamingMsgTimestamp: number | null = null
// 2026-10-27：同一 run 的事件去重——seq 单调递增，乱序/重放的事件直接丢弃
const lastSeqByRun: Record<string, number> = {}

// runId → 消息 id 映射：同一回答的两类事件（旧版 chat / 新版 session.message）
// 通过 runId 定位到同一条消息，避免双事件源重复追加
let runToMsgId: Record<string, string> = {}

// ===== 刷新竞态与诊断（2026-10-26） =====
// 背景：refreshMessages 原先「无条件下发远端结果」，而服务端存在 200+空/不完整的
// 合法返回（会话未初始化、transcript 未落盘、跨链聚合瞬时不全）。任何一次晚到的
// 刷新都会把已有历史抹掉 → 表现为「刚发消息，上文 AI 回复消失，回复完又全回来」。
// 修复：请求序号只认最新一次；会话已切换则丢弃；远端非权威或缩小历史时一律合并、
// 绝不缩小本地列表。

// 刷新请求序号：只有最后一次请求的响应允许落地
let refreshSeq = 0

/** 消息去重键：role + 正文前 300 字（忽略 thinking/toolCall 差异） */
function textOf(m: Message): string {
  if (!Array.isArray(m.content)) return ''
  return m.content
    .filter((c) => c.type === 'text')
    .map((c) => (c as { text?: string }).text || '')
    .join('\n')
    .trim()
}

function msgKey(m: Message): string {
  return `${m.role}|${textOf(m).slice(0, 300)}`
}

/**
 * timestamp 严格归一化：兼容 number / ISO 字符串。
 * 无法解析时返回 null（不返回 Date.now()，避免把缺时间戳的旧消息误判为"最新"）。
 */
function toMsStrict(ts: unknown): number | null {
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts
  if (typeof ts === 'string') {
    const n = Date.parse(ts)
    if (Number.isFinite(n)) return n
  }
  return null
}

/**
 * 按 timestamp 有序插入（2026-10-27）。
 * 背景：实时 chat 事件到达时间 ≠ 消息真实时间。若一律 push 到数组尾部，
 * 会出现「新命令在上、上一轮回复被追加到它下面」的错位；刷新走服务端排序才恢复。
 * 这里改为插入到时间序正确的位置：找不到可比时间戳时按原顺序追加（等同旧行为）。
 */
function insertByTs(arr: Message[], msg: Message): Message[] {
  const t = toMsStrict(msg.timestamp)
  const out = [...arr]
  if (t === null) {
    out.push(msg)
    return out
  }
  let i = out.length
  while (i > 0) {
    const prevT = toMsStrict(out[i - 1].timestamp)
    if (prevT === null || prevT <= t) break
    i--
  }
  out.splice(i, 0, msg)
  return out
}

/**
 * 合并消息列表（base 为主序，extra 里 base 没有的追加到尾部）。
 * assistant 的「流式片段 vs 最终全文」按前缀包含判定为同一条，避免出现双气泡。
 */
function mergeMessages(base: Message[], extra: Message[]): Message[] {
  let out = [...base]
  const seen = new Set(base.map(msgKey))
  const baseTexts = base.filter((m) => m.role === 'assistant').map(textOf)
  for (const m of extra) {
    const key = msgKey(m)
    if (seen.has(key)) continue
    if (m.role === 'assistant') {
      const t = textOf(m)
      const isFragment = t.length > 0 && baseTexts.some((bt) => {
        if (!bt) return false
        return bt === t || bt.startsWith(t) || t.startsWith(bt)
      })
      if (isFragment) continue
    }
    seen.add(key)
    // 2026-10-27: 不再无条件追加到尾部，按 timestamp 插入正确位置（防「回复插到新命令下面」）
    out = insertByTs(out, m)
  }
  return out
}

/** 诊断环：最近 40 次状态变更，出问题时可直接在控制台读 window.__chatDiag */
function chatDiag(tag: string, messages: Message[], extra?: Record<string, unknown>) {
  try {
    const g = globalThis as unknown as { __chatDiag?: unknown[] }
    if (!Array.isArray(g.__chatDiag)) g.__chatDiag = []
    g.__chatDiag.push({
      t: new Date().toISOString(),
      tag,
      n: messages.length,
      lastRole: messages[messages.length - 1]?.role ?? null,
      lastLen: messages.length ? textOf(messages[messages.length - 1]).length : 0,
      ...extra,
    })
    if (g.__chatDiag.length > 40) g.__chatDiag.shift()
  } catch {
    /* 诊断失败不影响主流程 */
  }
}

// ===== WebSocket 管理 =====

let ws: WebSocket | null = null
let subscribedKeys: Set<string> = new Set()
let reconnectCount = 0
// 兜底静默检测：如果 WS 事件中无明确 stopReason，静默 2 秒后从 transcript 刷新
let silenceTimer: ReturnType<typeof setTimeout> | null = null
let chatStoreRef: { getState: () => ChatStore } | null = null

// 2026-10-26：发送期间轮询兜底。
// 实证：gateway 事件确实广播到了浏览器（sent to 1 clients），但前端未渲染。
// 流式链路任何一环失效都不该导致「看不到回复」，故加一条与 WS 无关的独立通道：
// 发送后每 1.5s 回源 /messages，一旦观察到本次发送之后的 assistant 消息即收尾。
let sendPoll: ReturnType<typeof setInterval> | null = null

function stopSendPoll() {
  if (sendPoll) {
    clearInterval(sendPoll)
    sendPoll = null
  }
}

function startSendPoll(sendAt: number) {
  stopSendPoll()
  let ticks = 0
  sendPoll = setInterval(async () => {
    const st = chatStoreRef?.getState()
    if (!st || !st.sending) {
      stopSendPoll()
      return
    }
    ticks++
    await st.refreshMessages()
    const cur = chatStoreRef?.getState()
    if (!cur) return
    const replied = cur.messages.some(
      (m) => m.role === 'assistant' && (m.timestamp || 0) >= sendAt - 2000
    )
    if (replied || ticks >= 40) {
      cur.setSending(false)
      streamingMsgTimestamp = null
      stopSendPoll()
    }
  }, 1500)
}

function connectWs() {
  const token = getToken()
  if (!token) return

  if (ws && ws.readyState <= 1) return // 已连接或连接中

  const wsUrl = `ws://${window.location.host}/ws?token=${token}`
  console.log('[chatStore] Connecting WebSocket...')

  try {
    ws = new WebSocket(wsUrl)

    ws.onopen = () => {
      console.log('[chatStore] WebSocket connected')
      reconnectCount = 0
      chatStoreRef?.getState().setWsConnected(true)

      // 重新订阅
      for (const key of subscribedKeys) {
        ws!.send(JSON.stringify({ type: 'subscribe', sessionKey: key }))
      }
    }

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data)

        if (msg.type === 'chat' || msg.type === 'status') {
          // 2026-10-26：只处理「当前会话」的事件。
          // 采样实证：订阅 e2e 期间仍会收到钉钉会话的 session.message/status，
          // 这些事件会重置本会话的静默计时器 → 触发无谓刷新 → 历史被空/不全响应覆盖。
          const evKey = msg.sessionKey || msg.session?.sessionKey || msg.data?.sessionKey
          const store = chatStoreRef?.getState()
          const curKey = store?.sessionKey
          const isCurrent = !evKey || !curKey || evKey === curKey

          // 发送期间记录事件（诊断：确认事件是否到、key 是否匹配）
          if (store?.sending) {
            chatDiag(`ws:${msg.type}`, store.messages, {
              evKey: evKey || null,
              curKey: curKey || null,
              match: isCurrent,
              runId: msg.runId || null,
            })
          }

          // 重置静默计时器（兜底机制）
          if (silenceTimer) {
            clearTimeout(silenceTimer)
            silenceTimer = null
          }

          // 流式渲染只认当前会话的事件（避免把别的会话内容画进来）
          if (isCurrent && msg.type === 'chat') {
            store?.handleChatEvent(msg)
          }

          // 兜底刷新：只要还在发送中，任何事件都重新计时。
          // 不再要求 key 匹配——若事件 key 缺失/别名导致匹配失败，这里是唯一救命通道。
          if (chatStoreRef?.getState().sending) {
            silenceTimer = setTimeout(() => {
              silenceTimer = null
              // 不再无条件下发送中状态（否则「等待动画」会在回复到达前就消失），
              // 结束条件交给轮询与 stopReason 分支判定
              chatStoreRef?.getState().refreshMessages()
            }, 2000)
          }
        }
      } catch {
        // ignore parse errors
      }
    }

    ws.onclose = (event) => {
      console.log('[chatStore] WebSocket closed:', event.code)
      ws = null
      chatStoreRef?.getState().setWsConnected(false)
      if (event.code !== 1000 && reconnectCount < 5) {
        reconnectCount++
        setTimeout(() => connectWs(), 5000)
      }
    }

    ws.onerror = () => {
      console.error('[chatStore] WebSocket error')
    }
  } catch {
    console.error('[chatStore] WebSocket connection failed')
  }
}

function subscribeSessionKey(key: string) {
  subscribedKeys.add(key)
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type: 'subscribe', sessionKey: key }))
  }
}

function unsubscribeSessionKey(key: string) {
  subscribedKeys.delete(key)
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type: 'unsubscribe', sessionKey: key }))
  }
}

// ===== Store =====

export const useChatStore = create<ChatStore>((set, get) => {
  chatStoreRef = { getState: () => get() as ChatStore }

  return {
    sessionType: 'dashboard',
    workspaceId: null,
    sessionKey: 'agent:main:dashboard',
    sessionName: 'Dashboard 控制台',
    messages: [],
    loading: false,
    sending: false,
    error: null,
    wsConnected: false,

    switchSession: (workspaceId) => {
      const newSessionKey = getSessionKey(workspaceId)
      const newType: SessionType = workspaceId ? `workspace:${workspaceId}` : 'dashboard'

      // 取消订阅旧会话
      const oldKey = get().sessionKey
      if (oldKey !== newSessionKey) {
        unsubscribeSessionKey(oldKey)
      }

      // 订阅新会话
      subscribeSessionKey(newSessionKey)

      // 重置流式状态（切换会话时清除上一个会话的发送中状态，避免等待效果残留）
      streamingMsgTimestamp = null
      stopSendPoll()

      set({
        workspaceId,
        sessionType: newType,
        sessionKey: newSessionKey,
        sessionName: 'Dashboard 控制台',
        messages: [],
        error: null,
        sending: false,
      })

      // 加载消息
      get().refreshMessages()

      // 确保 WS 连接
      if (!ws) connectWs()
    },

    // G5: 切换到任意历史会话（按真实 sessionKey），支持继续对话
    switchToSession: (sessionKey, name) => {
      // 2026-10-08：workbench 会话 key 统一小写——gateway 对 sessionKey 做小写归一化
      // （test-A → agent:main:workbench:test-a），若前端用大写构造会导致新旧会话分离、
      // 新消息不并入历史。此处统一归一化，与 gateway 行为对齐。
      if (sessionKey.toLowerCase().startsWith('agent:main:workbench:')) {
        sessionKey = 'agent:main:workbench:' + sessionKey.slice('agent:main:workbench:'.length).toLowerCase()
      }
      const newType: SessionType = `session:${sessionKey}`

      // 取消订阅旧会话
      const oldKey = get().sessionKey
      if (oldKey !== sessionKey) {
        unsubscribeSessionKey(oldKey)
      }

      // 订阅新会话
      subscribeSessionKey(sessionKey)

      // 重置流式状态（切换会话时清除发送中状态）
      streamingMsgTimestamp = null
      stopSendPoll()

      set({
        workspaceId: null,
        sessionType: newType,
        sessionKey,
        sessionName: name || '历史会话',
        messages: [],
        error: null,
        sending: false,
      })

      // 加载消息
      get().refreshMessages()

      // 确保 WS 连接
      if (!ws) connectWs()
    },

    refreshMessages: async () => {
      const state = get()
      const reqSeq = ++refreshSeq
      const reqType = state.sessionType
      const reqKey = state.sessionKey
      set({ loading: true, error: null })

      try {
        const apiBase = getApiBase()
        let url: string

        if (state.sessionType.startsWith('workspace:')) {
          url = `${apiBase}/workspaces/${state.workspaceId}/messages`
        } else if (state.sessionType.startsWith('session:')) {
          url = `${apiBase}/sessions/${encodeURIComponent(state.sessionKey)}/messages`
        } else {
          url = `${apiBase}/sessions/dashboard/messages`
        }

        const res = await fetch(url, { credentials: 'include' })
        if (!res.ok) throw new Error('Failed to fetch messages')
        const data = await res.json()

        // 竞态防护①：只采纳最新一次请求的响应（晚到的旧响应直接作废）
        if (reqSeq !== refreshSeq) return
        // 竞态防护②：响应回来时已切换会话 → 丢弃（否则会用别的空间的快照覆盖当前）
        const now = get()
        if (now.sessionType !== reqType || now.sessionKey !== reqKey) return

        const remote: Message[] = Array.isArray(data.messages) ? data.messages : []
        const authoritative = data.authoritative !== false && !data.error
        const prev = now.messages

        // ① 非权威响应（会话未初始化 / transcript 未落盘）：一律不动本地。
        //    原先这里会 set({ messages: [] })，正是「上文 AI 回复消失」的直接成因。
        if (!authoritative) {
          chatDiag('refresh:skip-non-authoritative', prev, { remote: remote.length, reason: data.error || data.reason })
          set({ loading: false })
          return
        }

        // ② 远端为空但本地有内容：不覆盖（空结果永远不足以证明"没有历史"）
        if (remote.length === 0 && prev.length > 0) {
          chatDiag('refresh:skip-empty', prev, { remote: 0, sending: now.sending })
          set({ loading: false })
          return
        }

        // ③ 远端比本地少：只可能是不完整快照（transcript 只增不减）→ 取并集，绝不缩小
        // ④ 发送中：以远端为主序，把本地未落盘的流式/乐观消息补回尾部
        const shrinking = prev.length > remote.length
        const next = shrinking
          ? mergeMessages(prev, remote)
          : now.sending
            ? mergeMessages(remote, prev)
            : remote

        chatDiag(shrinking ? 'refresh:merge-shrink' : now.sending ? 'refresh:merge-sending' : 'refresh:replace', next, {
          remote: remote.length,
          prev: prev.length,
          sessionId: data.sessionId || null,
        })
        set({ messages: next, loading: false })
      } catch (err) {
        console.error('[chatStore] Fetch messages error:', err)
        set({ error: '获取消息历史失败', loading: false })
      }
    },

    sendMessage: async (text, opts) => {
      const state = get()
      if (!text.trim() || state.sending) return

      const skills = opts?.skills?.filter(Boolean) || []
      const expertPack = opts?.expertPack
      const expertMode = opts?.expertMode
      const spaceName = opts?.spaceName
      const workflow = opts?.workflow
      set({ sending: true, error: null })
      const sendAt = Date.now()

      // 立即添加用户消息到本地
      const userMessage: Message = {
        role: 'user',
        content: [{ type: 'text', text }],
        timestamp: Date.now(),
      }
      set(s => ({ messages: [...s.messages, userMessage] }))
      chatDiag('send:optimistic', get().messages)

      // 重置流式追踪
      streamingMsgTimestamp = null

      try {
        const apiBase = getApiBase()
        let url: string

        if (state.sessionType.startsWith('workspace:')) {
          url = `${apiBase}/workspaces/${state.workspaceId}/send`
        } else if (state.sessionType.startsWith('session:')) {
          url = `${apiBase}/sessions/${encodeURIComponent(state.sessionKey)}/send`
        } else {
          url = `${apiBase}/sessions/dashboard/send`
        }

        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text, skills, expertPack, expertMode, spaceName, workflow }),
          credentials: 'include',
        })

        if (!res.ok) {
          const data = await res.json().catch(() => ({ error: 'Send failed' }))
          throw new Error(data.error || 'Failed to send message')
        }

        const result = await res.json()

        // 记录 runId 用于流式追踪
        if (result.runId) {
        }

        // 2026-10-26：启动「发送期间轮询」独立通道。
        // 不再依赖 WS 是否连接/事件是否匹配——任何一环失效，UI 仍会在 ~1.5s 见到回复。
        startSendPoll(sendAt)
        // 兜底：60 秒超时
        setTimeout(() => {
          if (get().sending) {
            silenceTimer && clearTimeout(silenceTimer)
            silenceTimer = null
            stopSendPoll()
            get().refreshMessages().then(() => get().setSending(false))
            streamingMsgTimestamp = null
          }
        }, 60000)

      } catch (err) {
        console.error('[chatStore] Send error:', err)
        stopSendPoll()
        set({ error: (err as Error).message, sending: false })
      }
    },

    /**
     * 流式展示核心（req 6）：处理 WebSocket chat 事件
     * Gateway 发送的 chat 事件包含：
     * - sessionKey: 会话标识
     * - runId: 运行 ID（同一次回答的所有事件共享）
     * - seq: 序列号
     * - state: 'streaming' | 'done' | ...
     * - message/role/content: 消息内容
     * - stopReason: 完成原因（有值表示回答结束）
     */
    handleChatEvent: (payload) => {
      // 兼容旧嵌套结构：若消息被包在 data 字段（websocket.mjs 旧实现），先解包
      if (payload && typeof payload === 'object' && payload.data && typeof payload.data === 'object') {
        const nested = payload.data
        // 仅当 data 里包含真实消息字段时才解包，避免误伤 status 事件
        if (nested.content !== undefined || nested.message || nested.role === 'assistant' || nested.role === 'user') {
          payload = { ...payload, ...nested }
        }
      }

      const state = get()

      // 只处理当前会话的事件
      const eventSessionKey = payload.sessionKey || payload.session
      if (!eventSessionKey || eventSessionKey !== state.sessionKey) return

      // 只处理 assistant 的实时消息（user 消息已本地乐观添加，跳过避免重复）
      const role = payload.role || payload.message?.role || 'assistant'
      if (role !== 'assistant') return

      const runId = payload.runId
      const stopReason = payload.stopReason || payload.message?.stopReason

      // 2026-10-27：seq 去重。同一 run 内已处理过的序号（含回退/重放）直接丢弃，
      // 避免流式内容倒退或重复渲染。
      const seq = typeof payload.seq === 'number' ? payload.seq : null
      if (runId && seq !== null) {
        const lastSeq = lastSeqByRun[runId]
        if (lastSeq !== undefined && seq <= lastSeq) return
        lastSeqByRun[runId] = seq
        if (Object.keys(lastSeqByRun).length > 200) {
          for (const k of Object.keys(lastSeqByRun)) delete lastSeqByRun[k]
        }
      }
      // content 可能是 string 或 array，统一转 array
      let content = payload.content || payload.message?.content || []
      if (typeof content === 'string') {
        content = [{ type: 'text', text: content }]
      }
      // 防御：content 既非字符串也非数组时不进入渲染（否则 MessageItem 的 .filter 会抛错）
      if (!Array.isArray(content)) content = []

      // 新版 session.message 事件：按 messageId 去重（存在更新，否则追加）
      const msgId = payload.messageId || payload.id || payload.message?.id
      if (msgId) {
        // 优先通过 runToMsgId 映射定位：若该回答已通过旧版 chat 事件插入（run_xxx 或已升级的 msgId）
        const mappedId = runId ? runToMsgId[runId] : null
        const mappedExists = mappedId ? get().messages.some(m => m.id === mappedId) : false
        // 若新版事件无 runId（常见），则找最后一条 run_ 开头的流式消息（旧版 chat 插入的）
        const streamingMsg = !mappedExists ? get().messages.find(m => m.role === 'assistant' && m.id && m.id.startsWith('run_')) : null

        if (mappedExists) {
          // 通过 runId 映射定位到消息 → 更新并升级为真实 messageId
          set(s => ({
            messages: s.messages.map(m => m.id === mappedId ? { ...m, id: msgId, content: content as MessageContent[], stopReason } : m)
          }))
          if (runId) runToMsgId[runId] = msgId
        } else if (streamingMsg && streamingMsg.id) {
          // 找到流式消息 → 替换升级为真实 messageId，并更新映射（供后续旧版 chat final 定位）
          const smId = streamingMsg.id
          const oldRunId = smId.startsWith('run_') ? smId.slice(4) : null
          set(s => ({
            messages: s.messages.map(m => m.id === smId ? { ...m, id: msgId, content: content as MessageContent[], stopReason } : m)
          }))
          if (oldRunId) runToMsgId[oldRunId] = msgId
          if (runId) runToMsgId[runId] = msgId
        } else {
          const exists = get().messages.some(m => m.id === msgId)
          if (exists) {
            set(s => ({
              messages: s.messages.map(m => m.id === msgId ? { ...m, content: content as MessageContent[], stopReason } : m)
            }))
          } else {
            set(s => ({
              messages: insertByTs(s.messages, { id: msgId, role, content: content as MessageContent[], timestamp: toMsStrict(payload.timestamp) ?? Date.now(), stopReason } as Message)
            }))
          }
          if (runId) runToMsgId[runId] = msgId
        }
        streamingMsgTimestamp = null
      } else if (runId) {
        // 旧版 chat 事件（无 messageId）：通过 runToMsgId 映射定位——
        // 同一 run 的消息已存在（run_xxx 或已升级的真实 msgId）则更新，不存在才追加
        const mappedId = runToMsgId[runId]
        const mappedExists = mappedId ? get().messages.some(m => m.id === mappedId) : false
        if (mappedExists) {
          set(s => ({
            messages: s.messages.map(m => m.id === mappedId ? { ...m, content: content as MessageContent[], stopReason } : m)
          }))
        } else {
          const runMsgId = `run_${runId}`
          const exists = get().messages.some(m => m.id === runMsgId)
          if (exists) {
            set(s => ({
              messages: s.messages.map(m => m.id === runMsgId ? { ...m, content: content as MessageContent[], stopReason } : m)
            }))
          } else {
            set(s => ({
              messages: insertByTs(s.messages, { id: runMsgId, role, content: content as MessageContent[], timestamp: Date.now(), stopReason } as Message)
            }))
            runToMsgId[runId] = runMsgId
          }
        }
        streamingMsgTimestamp = null
      } else {
        // 兜底：无 messageId 也无 runId（几乎不会发生）
        if (streamingMsgTimestamp !== null) {
          set(s => ({
            messages: s.messages.map(m => {
              if (m.timestamp === streamingMsgTimestamp) {
                return { ...m, content: content as MessageContent[], stopReason }
              }
              return m
            })
          }))
        }
      }

      // 如果回答完成，做最终刷新
      if (stopReason || payload.state === 'done' || payload.state === 'complete') {
        streamingMsgTimestamp = null

        // 延迟 500ms 从 transcript 拉取最终完整结果（确保 transcript 已写入）
        setTimeout(() => {
          get().refreshMessages().then(() => {
            get().setSending(false)
          })
        }, 500)
      }
    },

    /** 停止生成：转发 Gateway sessions.abort（2026-10-27 C 档） */
    stopGeneration: async () => {
      const state = get()
      try {
        const apiBase = getApiBase()
        const res = await fetch(`${apiBase}/sessions/dashboard/stop`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionKey: state.sessionKey }),
          credentials: 'include',
        })
        if (!res.ok) {
          const data = await res.json().catch(() => ({ error: 'Stop failed' }))
          throw new Error(data.error || 'Stop failed')
        }
        chatDiag('stop:ok', get().messages)
      } catch (err: any) {
        console.error('[chatStore] stopGeneration error:', err.message)
        set({ error: '停止生成失败' })
      } finally {
        set({ sending: false })
      }
    },

    setWsConnected: (connected) => set({ wsConnected: connected }),
    setSending: (s) => set({ sending: s }),

    /**
     * 真实切换 OpenClaw 会话模式（2026-09-29 方案A：消息注入 /mode 命令）
     * 通过 gateway 向当前 sessionKey 发送 /mode plan|qa，由 session-mode-plugin
     * 在 before_dispatch 拦截并写 mode_state.json（不进入对话消息流展示）。
     */
    sendModeCommand: async (mode: 'plan' | 'qa') => {
      const state = get()
      const key = state.sessionKey
      if (!key) return
      try {
        const apiBase = getApiBase()
        let url: string
        if (state.sessionType.startsWith('workspace:')) {
          url = `${apiBase}/workspaces/${state.workspaceId}/send`
        } else if (state.sessionType.startsWith('session:')) {
          url = `${apiBase}/sessions/${encodeURIComponent(key)}/send`
        } else {
          url = `${apiBase}/sessions/dashboard/send`
        }
        const cmd = mode === 'plan' ? '/mode plan' : '/mode qa'
        // 2026-10-08 加固：显式校验响应，避免 302/404 静默失败
        // （曾导致 Dashboard 切 plan → 后端 mode_state 未更新 → 回退 qa）
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: cmd }),
          credentials: 'include',
        })
        if (!res.ok) {
          const data = await res.json().catch(() => ({}))
          throw new Error((data && data.error) || `模式切换失败：HTTP ${res.status}`)
        }
        console.log(`[chatStore] Mode command sent: ${cmd} → ${url}`)
      } catch (err) {
        console.error('[chatStore] sendModeCommand error:', err)
        // 显式提示，不再静默失败
        alert(`模式切换失败：${(err as Error).message}`)
      }
    },

    appendMessage: (msg) => set(s => {
      // 去重：按 timestamp + role + 文本前50字符
      const msgKey = `${msg.timestamp}_${msg.role}_${JSON.stringify(msg.content).slice(0, 50)}`
      const exists = s.messages.some(m => {
        const k = `${m.timestamp}_${m.role}_${JSON.stringify(m.content).slice(0, 50)}`
        return k === msgKey
      })
      if (exists) return s
      return { messages: [...s.messages, msg] }
    }),
  }
})
