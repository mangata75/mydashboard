/**
 * ChatPanel - 工作区聊天面板（dsh 极简风格）
 *
 * 需求9: 对话框左下角新增 工作空间选择 / 专家 / 技能 / 模式（交互与 WorkBuddy 一致）
 * 需求10: 点击工作空间只展示选中空间内容，不展示其他 list
 * 需求6: 流式展示（chatStore.handleChatEvent 实时更新）
 * 需求8: 保留现有 UI 风格、字体、颜色
 */

import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { Send, Loader2, RefreshCw, Bot, User, Copy, Check, ChevronDown, ChevronRight, Wrench, Layers, Plus, X, Terminal, Users, Code, Sparkles, Search, Square, ArrowDown } from 'lucide-react'
import { marked } from 'marked'
import { useChatStore } from '@/stores/chatStore'
import { useWorkspaceStore, type Workspace } from '@/stores/workspaceStore'
import { notifyDshSpacesChanged } from '@/lib/dshBridge'
import type { Message, MessageContent } from '@/types/chat'
import CreateWorkspaceModal from './CreateWorkspaceModal'
import WorkflowLiveView from './WorkflowLiveView'
import { useSkills, MAX_SKILLS_PER_SEND } from '@/hooks/useSkills'
import { useExpertPacks, expertPackMeta } from '@/hooks/useExpertPacks'

// ===== markdown 渲染工具 =====

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const mdRenderer = new marked.Renderer()
mdRenderer.html = (html: string) => escapeHtml(html)
mdRenderer.link = (href: string, title: string, text: string) => {
  if (!/^(https?:|mailto:|#|\/)/i.test(href || '')) {
    return text
  }
  const t = title ? ` title="${escapeHtml(title)}"` : ''
  return `<a href="${escapeHtml(href)}"${t} target="_blank" rel="noopener noreferrer">${text}</a>`
}

function renderMarkdown(text: string): string {
  try {
    return marked.parse(text, { renderer: mdRenderer, gfm: true, breaks: true }) as string
  } catch {
    return escapeHtml(text)
  }
}

// ===== 模式/专家配置 =====

type ModeType = 'default' | 'plan' | 'ask'

const MODE_CONFIG: Record<ModeType, { label: string; sub: string; desc: string }> = {
  default: { label: '默认', sub: 'Default', desc: '当前为默认模式，可高效执行并完成任务。' },
  plan: { label: '计划', sub: 'Plan', desc: '当前为计划模式，将先规划任务，等你确认后再执行。' },
  ask: { label: '仅问答', sub: 'Ask', desc: '当前为问答模式，适合问问题，找思路，无法做执行。' },
}

function ToggleSwitch({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onChange() }}
      className={`relative w-10 h-5 rounded-full transition-colors duration-200 flex-shrink-0 ${
        checked ? 'bg-[var(--ui-text-primary)]' : 'bg-[var(--ui-toggle-off)]'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-[var(--ui-bg-elevated)] shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  )
}

export default function ChatPanel() {
  const { messages, sending, loading, error, wsConnected, switchSession, switchToSession, refreshMessages, sendMessage, stopGeneration, sessionName } = useChatStore()
  const { workspaces, selectedWorkspaceId, fetchWorkspaces, selectWorkspace } = useWorkspaceStore()

  // workbench 空间（e2e/test-loop）合并进左下角空间选择器（读取统一走 /api/workbench/spaces）
  const [wbSpaces, setWbSpaces] = useState<{ name: string; taskCount: number; kind?: string }[]>([])
  const loadWbSpaces = useCallback(async () => {
    try {
      const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
      const apiBase = match ? match[1] + '/api' : (window.location.pathname.startsWith('/wb') ? '/wb/api' : '/api')
      const res = await fetch(`${apiBase}/workbench/spaces`, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        setWbSpaces(data.spaces || [])
      }
    } catch { /* 静默 */ }
  }, [])
  useEffect(() => {
    loadWbSpaces()
    const timer = setInterval(loadWbSpaces, 30000)
    return () => clearInterval(timer)
  }, [loadWbSpaces])

  // 跳过首次挂载：进入 ChatPanel 时会话已被上层（欢迎页/侧边栏）切换好，
  // 若此处再 switchSession 会清空 messages，导致刚发送的消息看不到。
  const isFirstMount = useRef(true)
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false
      return
    }
    switchSession(selectedWorkspaceId)
  }, [selectedWorkspaceId, switchSession])

  const loadWorkspaces = useCallback(() => { fetchWorkspaces() }, [fetchWorkspaces])
  useEffect(() => {
    loadWorkspaces()
    const timer = setInterval(loadWorkspaces, 30000)
    return () => clearInterval(timer)
  }, [loadWorkspaces])

  const currentWorkspace = workspaces.find(w => w.id === selectedWorkspaceId)
  // 统一空间列表：旧 workspace + workbench 空间（legacy 已含在 workspaces，避免重复）
  const allSpaces: { type: 'legacy' | 'workbench'; id?: string; name: string }[] = [
    ...workspaces.map(w => ({ type: 'legacy' as const, id: w.id, name: w.name })),
    ...wbSpaces.filter(s => s.kind !== 'legacy').map(s => ({ type: 'workbench' as const, name: s.name })),
  ]
  const currentSpaceName = currentWorkspace?.name ?? sessionName

  /** 新建 workbench 空间（统一走新路径 /api/workbench/spaces，会话 agent:main:workbench:{name}） */
  const createWbSpace = async (name: string) => {
    try {
      const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
      const apiBase = match ? match[1] + '/api' : (window.location.pathname.startsWith('/wb') ? '/wb/api' : '/api')
      const res = await fetch(`${apiBase}/workbench/spaces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
        credentials: 'include',
      })
      if (res.ok) {
        notifyDshSpacesChanged()
        await loadWbSpaces()
        switchToSession(`agent:main:workbench:${name}`, `空间·${name}`)
        return true
      }
      return false
    } catch { return false }
  }

  return (
    <div className="h-full flex flex-col bg-white">
      {/* 顶部栏 — 需求8: 保留现有风格 */}
      <div className="flex-shrink-0 h-12 flex items-center justify-between px-5 border-b border-[var(--ui-border)] bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-[var(--ui-text-secondary)] flex-shrink-0" />
          <span className="text-[14px] font-medium text-[var(--ui-text-primary)] truncate max-w-[220px]">{currentWorkspace?.name ?? sessionName}</span>
          {wsConnected && (
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--ui-text-tertiary)] flex-shrink-0" />
          )}
        </div>
        <button
          onClick={() => refreshMessages()}
          disabled={loading}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ui-bg-elevated)] text-[var(--ui-text-tertiary)] transition-colors disabled:opacity-50"
          title="刷新消息"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* 需求10: 不再展示 WorkspaceSidebar，只展示选中空间的消息 */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <MessageList messages={messages} loading={loading} sending={sending} onRetry={(text) => sendMessage(text)} />
      </div>

      {/* 工作流实时展示（对话内嵌 workflowProgress 流式模式） */}
      <WorkflowLiveView />

      {/* 错误提示条 */}
      {error && (
        <div className="flex-shrink-0 px-5 py-2 bg-red-50 border-t border-red-100 text-[13px] text-red-600">
          {error}
        </div>
      )}

      {/* 输入区域 — 需求9: 左下角工具栏 */}
      <div className="flex-shrink-0 border-t border-[var(--ui-border)] bg-white px-6 md:px-10 lg:px-14 py-4">
        <div className="w-full">
        <InputBar
          onSend={sendMessage}
          onStop={stopGeneration}
          disabled={sending}
          sending={sending}
          workspaces={workspaces}
          allSpaces={allSpaces}
          currentSpaceName={currentSpaceName}
          selectedWorkspaceId={selectedWorkspaceId}
          onSelectWorkspace={(id) => {
            const ws = workspaces.find(w => w.id === id)
            if (ws) {
              // 2026-09-29 迁移：旧 legacy 空间 → workbench 会话（专家团可用）
              selectWorkspace(null)
              switchToSession(`agent:main:workbench:${ws.name}`, `空间·${ws.name}`)
            } else {
              selectWorkspace(id)
              switchSession(id)
            }
          }}
          onSelectWbSpace={(name) => {
            selectWorkspace(null)
            switchToSession(`agent:main:workbench:${name}`, `空间·${name}`)
          }}
          onCreateWorkspace={async (name) => {
            await createWbSpace(name)
          }}
        />
        </div>
      </div>
    </div>
  )
}

/* ==================== 消息列表 ==================== */

function MessageList({ messages, loading, sending, onRetry }: { messages: Message[]; loading: boolean; sending: boolean; onRetry?: (text: string) => void }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const shouldAutoScroll = useRef(true)
  // 2026-10-27 C 档：是否贴底（控制「回到底部」按钮）
  const [atBottom, setAtBottom] = useState(true)

  useEffect(() => {
    if (shouldAutoScroll.current && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    }
  }, [messages, sending])

  const handleScroll = () => {
    if (containerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = containerRef.current
      const near = scrollHeight - scrollTop - clientHeight < 80
      shouldAutoScroll.current = near
      setAtBottom(near)
    }
  }

  const scrollToBottom = () => {
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: containerRef.current.scrollHeight, behavior: 'smooth' })
      shouldAutoScroll.current = true
      setAtBottom(true)
    }
  }

  // 重试目标：最后一条 user 文本 + 最后一条 assistant 下标
  const lastUserText = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.role === 'user') {
        const t = m.content.find(c => c.type === 'text')
        if (t && 'text' in t && typeof t.text === 'string') return t.text
      }
    }
    return ''
  })()
  let lastAssistantIdx = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant') { lastAssistantIdx = i; break }
  }

  // 2026-10-27：服务端会把「compaction / failover 后被重跑的上一回合」的中间碎片标记 superseded。
  // 连续 superseded 合并成一组折叠展示，避免同一回合看起来答了两遍。
  type RenderItem = { kind: 'msg'; msg: Message; idx: number } | { kind: 'folded'; msgs: Message[] }
  const renderItems: RenderItem[] = []
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].superseded) {
      const group: Message[] = []
      let j = i
      while (j < messages.length && messages[j].superseded) { group.push(messages[j]); j++ }
      renderItems.push({ kind: 'folded', msgs: group })
      i = j - 1
    } else {
      renderItems.push({ kind: 'msg', msg: messages[i], idx: i })
    }
  }

  if (loading && messages.length === 0) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 className="w-5 h-5 text-[var(--ui-text-quaternary)] animate-spin" />
      </div>
    )
  }

  return (
    <div ref={containerRef} onScroll={handleScroll} className="h-full overflow-y-auto overflow-x-hidden">
      <div className="px-6 md:px-10 lg:px-14 py-6 w-full">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24">
            <div className="w-12 h-12 rounded-xl bg-white border border-[var(--ui-border)] flex items-center justify-center mb-3">
              <Bot className="w-5 h-5 text-[var(--ui-text-tertiary)]" />
            </div>
            <p className="text-[13px] text-[var(--ui-text-tertiary)]">开始新的对话</p>
            <p className="text-[11px] text-[var(--ui-text-quaternary)] mt-1">输入消息开始与 AI 对话</p>
          </div>
        ) : (
          <div className="space-y-6">{/* WorkBuddy: message margin-bottom 24px */}
            {renderItems.map((item, k) =>
              item.kind === 'folded' ? (
                <SupersededGroup key={`folded-${item.msgs[0]?.timestamp || k}`} msgs={item.msgs} />
              ) : (
                // key 加入 role/id：仅用 timestamp+idx 在刷新替换时可能发生 DOM 复用错乱
                <MessageItem
                  key={`${item.msg.id || ''}-${item.msg.role}-${item.msg.timestamp || item.idx}-${item.idx}`}
                  message={item.msg}
                  onRetry={!sending && item.idx === lastAssistantIdx && lastUserText ? () => onRetry?.(lastUserText) : undefined}
                />
              )
            )}
          </div>
        )}

        {/* 发送中等待提示 — 需求6: 流式展示时仍有加载动画 */}
        {sending && (
          <div className="flex gap-2 mt-3">
            <div className="w-7 h-7 rounded-full bg-[var(--ui-bg-elevated)] border border-[var(--ui-border)] flex items-center justify-center flex-shrink-0">
              <Bot className="w-3.5 h-3.5 text-[var(--ui-text-secondary)]" />
            </div>
            <div className="flex items-center gap-1.5 py-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--ui-text-quaternary)] animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--ui-text-quaternary)] animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--ui-text-quaternary)] animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
          </div>
        )}

        {/* C 档：不在底部时显示「回到底部」（sticky 不占布局高度） */}
        {!atBottom && (
          <div className="sticky bottom-4 flex justify-center pointer-events-none">
            <button
              onClick={scrollToBottom}
              className="pointer-events-auto flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[var(--ui-border-strong)] shadow-sm text-[11px] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-bg-elevated)] transition-colors"
            >
              <ArrowDown className="w-3 h-3" /> 回到底部
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ==================== 单条消息 ==================== */

/**
 * 被「上下文压缩 / 模型 failover」打断的上一回合碎片：
 * 默认折叠成一行提示，点开可看中间过程（弱化显示）。
 */
function SupersededGroup({ msgs }: { msgs: Message[] }) {
  return (
    <details className="rounded-xl border border-dashed border-[var(--ui-border-strong)] bg-[var(--ui-bg-subtle)] px-3 py-2">
      <summary className="text-[11px] text-[var(--ui-text-quaternary)] cursor-pointer select-none hover:text-[var(--ui-text-tertiary)]">
        ⚠️ 上下文压缩 / 模型切换后重新执行，已折叠 {msgs.length} 条中间过程
      </summary>
      <div className="mt-3 space-y-4 opacity-60">
        {msgs.map((m, i) => (
          <MessageItem key={`sf-${m.id || ''}-${m.timestamp || i}-${i}`} message={m} />
        ))}
      </div>
    </details>
  )
}

function MessageItem({ message, onRetry }: { message: Message; onRetry?: () => void }) {
  const isUser = message.role === 'user'
  const textBlocks = message.content.filter(c => c.type === 'text')
  const thinkingBlocks = message.content.filter(c => c.type === 'thinking')
  const toolCalls = message.content.filter(c => c.type === 'toolCall')

  return (
    <div className={`group flex gap-2 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
      <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 bg-[var(--ui-bg-elevated)] border border-[var(--ui-border)]">
        {isUser ? (
          <User className="w-3.5 h-3.5 text-[var(--ui-text-body)]" />
        ) : (
          <Bot className="w-3.5 h-3.5 text-[var(--ui-text-secondary)]" />
        )}
      </div>

      <div className={`flex flex-col gap-2 w-full min-w-0 ${isUser ? 'items-end' : 'items-start'}`}>
        {thinkingBlocks.length > 0 && (
          <details className="w-full">
            <summary className="text-[13px] text-[var(--ui-text-tertiary)] cursor-pointer select-none hover:text-[var(--ui-text-secondary)]">
              思考过程
            </summary>
            <div className="mt-1 px-3 py-2 rounded-[var(--chat-radius-md)] bg-[var(--ui-bg-subtle)] border border-[var(--ui-border)] text-[13px] text-[var(--ui-text-tertiary)] whitespace-pre-wrap max-h-40 overflow-y-auto">
              {thinkingBlocks.map((b, i) => <div key={i}>{b.thinking}</div>)}
            </div>
          </details>
        )}

        {toolCalls.map((tc, i) => (
          <ToolCallCard key={`tc-${i}`} call={tc as Extract<MessageContent, { type: 'toolCall' }>} />
        ))}

        {textBlocks.map((block, i) => (
          <TextBubble key={i} text={block.text} isUser={isUser} />
        ))}

        <span className="flex items-center gap-2 text-[11px] leading-4 text-[var(--ui-text-quaternary)] px-1">
          {message.timestamp && (
            <span>{new Date(message.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
          )}
          {message.model && <span>{message.model}</span>}
          {onRetry && (
            <button
              onClick={onRetry}
              title="用相同内容重新生成"
              className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 text-[var(--ui-text-tertiary)] hover:text-[var(--ui-text-secondary)]"
            >
              <RefreshCw className="w-3 h-3" /> 重试
            </button>
          )}
        </span>
      </div>
    </div>
  )
}

// 超长消息收起高度（max-h-52 = 208px）
const COLLAPSE_MAX_H = 208

function TextBubble({ text, isUser }: { text: string; isUser: boolean }) {
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  // 2026-10-27：流式期间 text 高频变化，缓存 markdown 渲染结果，避免每个事件全量重解析
  const html = useMemo(() => renderMarkdown(text), [text])

  // 超长消息：固定收起高度，超过则显示「展开/收起」
  useEffect(() => {
    const el = contentRef.current
    if (el) {
      setOverflowing(el.scrollHeight > COLLAPSE_MAX_H)
    }
    setExpanded(false)
  }, [text])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* 剪贴板不可用时静默 */ }
  }

  return (
    <div className="group relative">
      <button
        onClick={handleCopy}
        title={copied ? '已复制' : '复制内容'}
        className={`absolute -top-1.5 ${isUser ? '-left-1.5' : '-right-1.5'} w-5 h-5 rounded bg-[var(--ui-bg-elevated)] border border-[var(--ui-border-strong)] text-[var(--ui-text-tertiary)] hover:text-[var(--ui-text-body)] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10`}
      >
        {copied ? <Check className="w-2.5 h-2.5 text-emerald-600" /> : <Copy className="w-2.5 h-2.5" />}
      </button>

      <div
        className={`px-4 py-2.5 text-[14px] leading-[1.6] break-words overflow-x-auto rounded-[var(--chat-radius-lg)] ${isUser ? 'max-w-[720px]' : 'w-full'} ${
          isUser
            ? 'bg-[var(--ui-bg-elevated)] text-[var(--ui-text-primary)]'
            : 'bg-transparent text-[var(--ui-text-secondary)]'
        }`}
      >
        <div
          ref={contentRef}
          className={`markdown-body ${!expanded && overflowing ? 'max-h-52 overflow-y-hidden relative' : ''}`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {overflowing && (
          <button
            onClick={() => setExpanded(!expanded)}
            className={`mt-1.5 flex items-center gap-1 text-[11px] transition-colors ${
              isUser ? 'text-[var(--ui-text-tertiary)] hover:text-[var(--ui-text-primary)]' : 'text-[var(--ui-text-tertiary)] hover:text-[var(--ui-text-primary)]'
            }`}
          >
            {expanded ? <><ChevronDown className="w-3 h-3" /> 收起</> : <><ChevronRight className="w-3 h-3" /> 展开全文</>}
          </button>
        )}
      </div>
    </div>
  )
}

function ToolCallCard({ call }: { call: Extract<MessageContent, { type: 'toolCall' }> }) {
  const [expanded, setExpanded] = useState(false)
  const argsText = JSON.stringify(call.arguments, null, 2)
  const argPreview = JSON.stringify(call.arguments)?.slice(0, 80)

  return (
    <div className="w-full rounded-[var(--chat-radius-lg)] border border-[var(--ui-border)] bg-[var(--ui-bg-subtle)] overflow-hidden border-l-2 border-l-[var(--ui-border-heavy)]">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5 hover:bg-[var(--ui-bg-hover)] transition-colors text-left"
      >
        <span className="w-5 h-5 rounded bg-[var(--ui-bg-elevated)] flex items-center justify-center flex-shrink-0">
          <Wrench className="w-2.5 h-2.5 text-[var(--ui-text-tertiary)]" />
        </span>
        <span className="text-[11px] font-medium text-[var(--ui-text-secondary)] flex-shrink-0">调用工具</span>
        <code className="text-[11px] text-[var(--ui-text-body)] bg-[var(--ui-bg-elevated)] rounded px-1 py-0.5 flex-shrink-0">{call.name}</code>
        <span className="text-[11px] text-[var(--ui-text-tertiary)] line-clamp-2 w-full md:w-auto md:flex-1 min-w-0 ml-1 break-all" title={argPreview}>{argPreview}</span>
        {expanded ? (
          <ChevronDown className="w-3 h-3 text-[var(--ui-text-tertiary)] flex-shrink-0" />
        ) : (
          <ChevronRight className="w-3 h-3 text-[var(--ui-text-tertiary)] flex-shrink-0" />
        )}
      </button>
      {expanded && (
        <pre className="mx-2.5 mb-2.5 p-2 rounded-[var(--chat-radius-md)] bg-white border border-[var(--ui-border)] text-[11px] text-[var(--ui-text-body)] whitespace-pre-wrap break-all max-h-48 overflow-y-auto">
          {argsText}
        </pre>
      )}
    </div>
  )
}

/* ==================== 输入栏 — 需求9: 左下角工具栏 ==================== */

function InputBar({
  onSend,
  onStop,
  disabled,
  sending,
  workspaces,
  allSpaces,
  currentSpaceName,
  selectedWorkspaceId,
  onSelectWorkspace,
  onSelectWbSpace,
  onCreateWorkspace,
}: {
  onSend: (text: string, opts?: { skills?: string[]; expertPack?: string; expertMode?: string; spaceName?: string; workflow?: string }) => void
  onStop?: () => void
  disabled: boolean
  sending: boolean
  workspaces: Workspace[]
  allSpaces?: { type: 'legacy' | 'workbench'; id?: string; name: string }[]
  currentSpaceName?: string
  selectedWorkspaceId: string | null
  onSelectWorkspace: (id: string) => void
  onSelectWbSpace?: (name: string) => void
  onCreateWorkspace: (name: string) => Promise<void>
}) {
  const [input, setInput] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // 需求9: 工具栏状态
  const [mode, setMode] = useState<ModeType>('default')
  const [selectedExpert, setSelectedExpert] = useState<string | null>(null)
  // 技能多选（最多 MAX_SKILLS_PER_SEND 个）
  const [selectedSkills, setSelectedSkills] = useState<string[]>([])
  const [skillSearch, setSkillSearch] = useState('')

  // 实时技能列表（后端转发 Gateway skills.status）
  const { skills: skillList, loading: skillLoading, reload: reloadSkills } = useSkills()

  // 2026-09-29 方案A：真实切换 OpenClaw 会话模式（注入 /mode 命令）
  const sendModeCommand = useChatStore((s) => s.sendModeCommand)

  // 真实专家团包（/api/workbench/experts：test-case-designer / api-test-squad）
  const { packs: expertPacks, loading: expertLoading } = useExpertPacks()

  // 弹出菜单
  const [activeMenu, setActiveMenu] = useState<'workspace' | 'mode' | 'expert' | 'skill' | null>(null)
  // 专家多级菜单：hoverCat=第一级（single/team）| hoverTeam=第三级（团队名）右侧展开
  const [hoverCat, setHoverCat] = useState<'single' | 'team' | null>(null)
  const [hoverTeam, setHoverTeam] = useState<string | null>(null)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // 点击外部关闭菜单
  useEffect(() => {
    if (!activeMenu) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenu(null)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [activeMenu])

  /** 切换技能选中状态（多选，最多 MAX_SKILLS_PER_SEND 个） */
  const toggleSkill = (key: string) => {
    setSelectedSkills(prev => {
      if (prev.includes(key)) return prev.filter(k => k !== key)
      if (prev.length >= MAX_SKILLS_PER_SEND) return prev
      return [...prev, key]
    })
  }

  const handleSend = () => {
    if (!input.trim() || disabled || sending) return
    const raw = input.trim()
    // 工作流触发：`wf:<name>: <args>` 前缀 → 剥离前缀，消息体带 workflow 字段
    const wfMatch = raw.match(/^wf:([A-Za-z0-9_-]+):?\s*([\s\S]*)$/)
    if (wfMatch) {
      const wfName = wfMatch[1]
      const wfArgs = wfMatch[2].trim() || wfName
      onSend(wfArgs, { workflow: wfName, skills: selectedSkills })
      setInput('')
      return
    }
    onSend(raw, { skills: selectedSkills, expertPack: selectedExpert || undefined, expertMode: selectedExpertObj ? expertPackMeta(selectedExpertObj).defaultMode : undefined })
    setInput('')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value)
    const el = e.target
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 200) + 'px'
  }

  const handleModeChange = (target: ModeType) => {
    if (target === 'plan') {
      const next = mode === 'plan' ? 'default' : 'plan'
      setMode(next)
      // 2026-09-29 方案A：真实切换 OpenClaw 会话模式（注入 /mode 命令）
      if (next === 'plan') sendModeCommand('plan')
    } else if (target === 'ask') {
      const next = mode === 'ask' ? 'default' : 'ask'
      setMode(next)
      if (next === 'ask') sendModeCommand('qa')
    }
  }

  const currentMode = MODE_CONFIG[mode]
  const selectedExpertObj = expertPacks.find(p => p.name === selectedExpert)
  const selectedSkillObjs = skillList.filter(s => selectedSkills.includes(s.skillKey))
  const selectedWs = workspaces.find(w => w.id === selectedWorkspaceId)
  const filteredSkills = skillList.filter(s =>
    s.name.toLowerCase().includes(skillSearch.toLowerCase()) ||
    s.desc.toLowerCase().includes(skillSearch.toLowerCase())
  )
  const isSkillFull = selectedSkills.length >= MAX_SKILLS_PER_SEND

  return (
    <>
      <div className="relative">
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            placeholder="输入消息..."
            disabled={disabled}
            rows={1}
            className="flex-1 px-4 py-3 rounded-[var(--chat-radius-lg)] border border-[var(--ui-border-strong)] bg-[var(--ui-bg-muted)] text-[14px] text-[var(--ui-text-secondary)] placeholder-[var(--ui-text-muted)] focus:outline-none focus:border-indigo-400 focus:bg-white transition-all resize-none"
            style={{ fontSize: '14px', lineHeight: '1.6', minHeight: '56px', maxHeight: '220px' }}
          />
          {sending ? (
            <button
              onClick={onStop}
              title="停止生成"
              className="w-10 h-10 rounded-xl bg-[var(--ui-text-secondary)] text-white flex items-center justify-center hover:bg-[var(--ui-text-primary)] transition-all flex-shrink-0"
            >
              <Square className="w-3.5 h-3.5" fill="currentColor" />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={disabled || !input.trim()}
              className="w-10 h-10 rounded-[var(--chat-radius-lg)] bg-[var(--ui-text-primary)] text-white flex items-center justify-center hover:bg-[var(--ui-text-secondary)] hover:shadow-lg hover:shadow-indigo-500/15 transition-all disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:shadow-none flex-shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 需求9: 左下角工具栏 — 工作空间选择 / 专家 / 技能 / 模式 */}
        <div className="flex items-center gap-1.5 mt-2 flex-wrap" ref={menuRef}>
          {/* 工作空间选择 */}
          <div className="relative">
            <button
              onClick={() => setActiveMenu(activeMenu === 'workspace' ? null : 'workspace')}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] transition-colors ${
                activeMenu === 'workspace'
                  ? 'bg-black/[0.06] text-[var(--ui-text-primary)] border border-transparent font-semibold'
                  : 'text-[var(--ui-text-tertiary)] hover:bg-[var(--ui-bg-elevated)] border border-transparent'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span className="truncate max-w-[80px]">{selectedWs?.name ?? (currentSpaceName && currentSpaceName !== 'Dashboard 控制台' ? currentSpaceName : '选择空间')}</span>
              <ChevronDown className="w-2.5 h-2.5" />
            </button>

            {activeMenu === 'workspace' && (
              <div className="absolute bottom-full left-0 mb-1.5 w-56 bg-white rounded-xl border border-[var(--ui-border)] shadow-lg z-50 flex flex-col">
                <div className="p-2 border-b border-[var(--ui-border)]">
                  <div className="flex items-center gap-2 bg-[var(--ui-bg-muted)] rounded-lg px-2.5 py-1.5">
                    <Search className="w-3 h-3 text-[var(--ui-text-quaternary)]" />
                    <input
                      type="text"
                      placeholder="搜索工作空间"
                      className="bg-transparent text-[11px] text-[var(--ui-text-secondary)] outline-none w-full placeholder-[var(--ui-text-muted)]"
                    />
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto py-1" style={{ maxHeight: 160 }}>
                  {(() => {
                    // 统一空间列表：旧 workspace + workbench 空间（e2e/test-loop）
                    const list = allSpaces && allSpaces.length > 0
                      ? allSpaces
                      : workspaces.map(w => ({ type: 'legacy' as const, id: w.id, name: w.name }))
                    if (list.length === 0) {
                      return <div className="px-3 py-4 text-[11px] text-[var(--ui-text-quaternary)] text-center">暂无工作空间</div>
                    }
                    return list.map((sp) => {
                      const isSel = sp.type === 'legacy'
                        ? selectedWorkspaceId === sp.id
                        : currentSpaceName === `空间·${sp.name}`
                      return (
                        <button
                          key={sp.type + sp.name}
                          onClick={() => {
                            if (sp.type === 'workbench') {
                              onSelectWbSpace?.(sp.name)
                            } else {
                              onSelectWorkspace(sp.id!)
                            }
                            setActiveMenu(null)
                          }}
                          className={`w-full flex items-center gap-2 px-3 py-1.5 text-[11px] transition-colors ${
                            isSel
                              ? 'bg-indigo-50 text-[var(--ui-text-primary)] font-medium'
                              : 'text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-elevated)]'
                          }`}
                        >
                          <Layers className={`w-3 h-3 flex-shrink-0 ${sp.type === 'workbench' ? 'text-[var(--ui-text-tertiary)]' : 'text-[var(--ui-text-tertiary)]'}`} />
                          <span className="flex-1 text-left truncate">{sp.name}</span>
                          {isSel && (
                            <Check className="w-3 h-3 text-[var(--ui-text-secondary)]" />
                          )}
                        </button>
                      )
                    })
                  })()}
                </div>
                <div className="border-t border-[var(--ui-border)] p-1.5">
                  <button
                    onClick={() => {
                      setActiveMenu(null)
                      setShowCreateModal(true)
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-elevated)] rounded-lg transition-colors"
                  >
                    <Plus className="w-3 h-3 text-[var(--ui-text-tertiary)]" />
                    <span>新建工作空间</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 专家 */}
          <div className="relative">
            <button
              onClick={() => setActiveMenu(activeMenu === 'expert' ? null : 'expert')}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] transition-colors ${
                activeMenu === 'expert' || selectedExpert
                  ? 'bg-black/[0.06] text-[var(--ui-text-primary)] border border-transparent font-semibold'
                  : 'text-[var(--ui-text-tertiary)] hover:bg-[var(--ui-bg-elevated)] border border-transparent'
              }`}
            >
              <Users className="w-3 h-3" />
              <span>{selectedExpertObj ? expertPackMeta(selectedExpertObj).name : '专家'}</span>
              {selectedExpert && (
                <button
                  onClick={(e) => { e.stopPropagation(); setSelectedExpert(null) }}
                  className="hover:bg-black/10 rounded p-0.5"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
              {!selectedExpert && <ChevronDown className="w-2.5 h-2.5" />}
            </button>

            {activeMenu === 'expert' && (
              <div className="absolute bottom-full left-0 mb-1.5 w-40 bg-white rounded-xl border border-[var(--ui-border)] shadow-lg py-1 z-50">
                {expertLoading && <div className="px-3 py-2 text-[11px] text-[var(--ui-text-quaternary)] text-center">加载专家团...</div>}
                {!expertLoading && (
                  <>
                    {/* 第一级：单个专家（hover 右侧展开） */}
                    <div className="relative" onMouseEnter={() => setHoverCat('single')}>
                      <button
                        onClick={() => setHoverCat('single')}
                        className={`w-full flex items-center gap-2 px-3 py-2 text-[11px] transition-colors ${
                          hoverCat === 'single' ? 'bg-[var(--ui-bg-elevated)] text-[var(--ui-text-primary)]' : 'text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-elevated)]'
                        }`}
                      >
                        <span className="flex-1 text-left">单个专家</span>
                        <ChevronRight className="w-3 h-3 text-[var(--ui-text-quaternary)]" />
                      </button>
                      {hoverCat === 'single' && (
                        <div className="absolute left-full bottom-0 ml-1 min-w-[11rem] whitespace-nowrap bg-white rounded-xl border border-[var(--ui-border)] shadow-lg py-1 z-50">
                          <div className="px-3 py-1 text-[11px] text-[var(--ui-text-quaternary)] font-medium">单个专家</div>
                          {expertPacks.filter((e) => e.expertType !== 'team').map((expert) => {
                            const meta = expertPackMeta(expert)
                            return (
                              <button
                                key={expert.name}
                                onClick={() => { setSelectedExpert(expert.name); setActiveMenu(null); setHoverCat(null) }}
                                className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-elevated)] transition-colors"
                              >
                                <span className="flex-1 text-left">{meta.name}</span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                    {/* 第一级：专家团（hover 右侧展开 → 第三级成员） */}
                    <div className="relative" onMouseEnter={() => setHoverCat('team')}>
                      <button
                        onClick={() => setHoverCat('team')}
                        className={`w-full flex items-center gap-2 px-3 py-2 text-[11px] transition-colors ${
                          hoverCat === 'team' ? 'bg-[var(--ui-bg-elevated)] text-[var(--ui-text-primary)]' : 'text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-elevated)]'
                        }`}
                      >
                        <span className="flex-1 text-left">专家团</span>
                        <ChevronRight className="w-3 h-3 text-[var(--ui-text-quaternary)]" />
                      </button>
                      {hoverCat === 'team' && (
                        <div className="absolute left-full bottom-0 ml-1 min-w-[11rem] whitespace-nowrap bg-white rounded-xl border border-[var(--ui-border)] shadow-lg py-1 z-50">
                          <div className="px-3 py-1 text-[11px] text-[var(--ui-text-quaternary)] font-medium">专家团</div>
                          {expertPacks.filter((e) => e.expertType === 'team').map((expert) => {
                            const meta = expertPackMeta(expert)
                            const members = expert.members || []
                            return (
                              <div className="relative" key={expert.name} onMouseEnter={() => setHoverTeam(expert.name)}>
                                <button
                                  onClick={() => { setSelectedExpert(expert.name); setActiveMenu(null); setHoverCat(null); setHoverTeam(null) }}
                                  className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-elevated)] transition-colors"
                                >
                                  <span className="flex-1 text-left">{meta.name}</span>
                                  <span className="text-[11px] text-[var(--ui-text-quaternary)]">{members.length}人</span>
                                  {members.length > 0 && <ChevronRight className="w-3 h-3 text-[var(--ui-text-quaternary)]" />}
                                </button>
                                {/* 第三级：团队成员（hover 展开，只读） */}
                                {hoverTeam === expert.name && members.length > 0 && (
                                  <div className="absolute left-full bottom-0 ml-1 min-w-[11rem] whitespace-nowrap bg-white rounded-xl border border-[var(--ui-border)] shadow-lg py-1 z-50">
                                    <div className="px-3 py-1 text-[11px] text-[var(--ui-text-quaternary)] font-medium">成员</div>
                                    {members.map((m) => (
                                      <div key={m.id} className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] text-[var(--ui-text-body)]">
                                        <span className="flex-1 text-left">{m.displayName}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* 技能 */}
          <div className="relative">
            <button
              onClick={() => setActiveMenu(activeMenu === 'skill' ? null : 'skill')}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] transition-colors ${
                activeMenu === 'skill' || selectedSkills.length > 0
                  ? 'bg-black/[0.06] text-[var(--ui-text-primary)] border border-transparent font-semibold'
                  : 'text-[var(--ui-text-tertiary)] hover:bg-[var(--ui-bg-elevated)] border border-transparent'
              }`}
            >
              <Code className="w-3 h-3" />
              <span className="truncate max-w-[60px]">{selectedSkills.length > 0 ? `技能(${selectedSkills.length})` : '技能'}</span>
              <ChevronDown className="w-2.5 h-2.5" />
            </button>

            {activeMenu === 'skill' && (
              <div className="absolute bottom-full left-0 mb-1.5 w-64 bg-white rounded-xl border border-[var(--ui-border)] shadow-lg z-50 flex flex-col" style={{ maxHeight: 260 }}>
                <div className="px-2.5 py-2 border-b border-[var(--ui-border)] flex-shrink-0">
                  <div className="flex items-center gap-2 bg-[var(--ui-bg-muted)] rounded-lg px-2.5 py-1.5">
                    <Search className="w-3 h-3 text-[var(--ui-text-quaternary)]" />
                    <input
                      type="text"
                      value={skillSearch}
                      onChange={(e) => setSkillSearch(e.target.value)}
                      placeholder="搜索技能"
                      className="bg-transparent text-[11px] text-[var(--ui-text-secondary)] outline-none w-full placeholder-[var(--ui-text-muted)]"
                    />
                  </div>
                </div>
                <div className="overflow-y-auto flex-1 py-1">
                  {skillLoading && filteredSkills.length === 0 ? (
                    <div className="px-3 py-3 text-[11px] text-[var(--ui-text-quaternary)] text-center">加载技能中...</div>
                  ) : filteredSkills.length === 0 ? (
                    <div className="px-3 py-3 text-[11px] text-[var(--ui-text-quaternary)] text-center">未找到匹配技能</div>
                  ) : (
                    filteredSkills.map((skill) => {
                      const isSel = selectedSkills.includes(skill.skillKey)
                      return (
                        <button
                          key={skill.skillKey}
                          onClick={() => {
                            if (!isSel && isSkillFull) return
                            toggleSkill(skill.skillKey)
                            setSkillSearch('')
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-[var(--ui-bg-elevated)] transition-colors"
                        >
                          <div className="flex items-start gap-2">
                            <Sparkles className={`w-3 h-3 mt-0.5 flex-shrink-0 ${isSel ? 'text-emerald-500' : 'text-[var(--ui-text-secondary)]'}`} />
                            <div className="min-w-0">
                              <div className="text-[11px] text-[var(--ui-text-secondary)] font-medium truncate">
                                {skill.name}{isSel && <span className="ml-1 text-emerald-500">✓</span>}
                              </div>
                              <div className="text-[11px] text-[var(--ui-text-quaternary)] truncate">{skill.desc}</div>
                            </div>
                          </div>
                        </button>
                      )
                    })
                  )}
                </div>
                <div className="border-t border-[var(--ui-border)] px-2.5 py-1.5 flex-shrink-0 flex items-center justify-between">
                  <span className="text-[11px] text-[var(--ui-text-quaternary)]">已选 {selectedSkills.length}/{MAX_SKILLS_PER_SEND}</span>
                  <div className="flex items-center gap-2">
                    {isSkillFull && <span className="text-[11px] text-amber-500">最多选 {MAX_SKILLS_PER_SEND} 个</span>}
                    <button onClick={() => reloadSkills()} className="text-[11px] text-[var(--ui-text-tertiary)] hover:text-[var(--ui-text-secondary)] transition-colors flex items-center gap-0.5">
                      <RefreshCw className="w-2.5 h-2.5" />刷新
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 已选技能 chips */}
          {selectedSkillObjs.map(skill => (
            <span key={skill.skillKey} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ui-bg-elevated)] text-[var(--ui-text-body)] text-[11px]">
              <Sparkles className="w-3 h-3" />
              <span className="truncate max-w-[90px]">{skill.name}</span>
              <button onClick={() => toggleSkill(skill.skillKey)} className="hover:bg-black/10 rounded p-0.5">
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}

          {/* 模式 */}
          <div className="relative">
            <button
              onClick={() => setActiveMenu(activeMenu === 'mode' ? null : 'mode')}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] transition-colors ${
                activeMenu === 'mode' || mode !== 'default'
                  ? 'bg-black/[0.06] text-[var(--ui-text-primary)] border border-transparent font-semibold'
                  : 'text-[var(--ui-text-tertiary)] hover:bg-[var(--ui-bg-elevated)] border border-transparent'
              }`}
            >
              <Terminal className="w-3 h-3" />
              <span>{currentMode.label}</span>
              <ChevronDown className="w-2.5 h-2.5" />
            </button>

            {activeMenu === 'mode' && (
              <div className="absolute bottom-full left-0 mb-1.5 w-56 bg-white rounded-xl border border-[var(--ui-border)] shadow-lg p-3 z-50">
                <p className="text-[11px] text-[var(--ui-text-tertiary)] mb-2.5 leading-relaxed">{currentMode.desc}</p>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[var(--ui-text-secondary)]">
                      计划 <span className="text-[var(--ui-text-quaternary)] text-[11px]">Plan</span>
                    </span>
                    <ToggleSwitch
                      checked={mode === 'plan'}
                      onChange={() => handleModeChange('plan')}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[var(--ui-text-secondary)]">
                      仅问答 <span className="text-[var(--ui-text-quaternary)] text-[11px]">Ask</span>
                    </span>
                    <ToggleSwitch
                      checked={mode === 'ask'}
                      onChange={() => handleModeChange('ask')}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 创建工作空间弹框 */}
      {showCreateModal && (
        <CreateWorkspaceModal
          onClose={() => setShowCreateModal(false)}
          onCreate={async (name) => {
            await onCreateWorkspace(name)
            setShowCreateModal(false)
          }}
        />
      )}
    </>
  )
}
