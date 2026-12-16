/**
 * ChatPanel - 工作区聊天面板
 * 
 * 灰色简约风格，宽松布局
 * 
 * G5: 支持切换到任意历史会话（顶部下拉），按真实 sessionKey 继续对话
 * G6: 消息渲染升级 - marked markdown + toolCall 卡片 + 复制按钮
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import { Send, Loader2, RefreshCw, Bot, User, Copy, Check, ChevronDown, ChevronRight, Wrench, PanelLeft, PanelLeftClose, Layers, Plus, X } from 'lucide-react'
import { marked } from 'marked'
import { useChatStore } from '@/stores/chatStore'
import { useWorkspaceStore, type Workspace } from '@/stores/workspaceStore'
import type { Message, MessageContent } from '@/types/chat'
import CreateWorkspaceModal from './CreateWorkspaceModal'

// ===== G6: markdown 渲染工具 =====

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// 覆写 renderer：raw HTML 转义（防 XSS），链接协议白名单
const mdRenderer = new marked.Renderer()
mdRenderer.html = (html: string) => escapeHtml(html)
mdRenderer.link = (href: string, title: string, text: string) => {
  if (!/^(https?:|mailto:|#|\/)/i.test(href || '')) {
    return text // javascript: 等危险协议直接丢弃链接，只显示文本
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

// 移动端检测（<768px）
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768)
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return isMobile
}

export default function ChatPanel() {
  const { messages, sending, loading, error, wsConnected, switchSession, refreshMessages, sendMessage, sessionName, sessionKey } = useChatStore()
  const { workspaces, selectedWorkspaceId, fetchWorkspaces, createWorkspace, selectWorkspace } = useWorkspaceStore()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const isMobile = useIsMobile()
  
  useEffect(() => {
    switchSession(selectedWorkspaceId)
  }, [selectedWorkspaceId, switchSession])

  // 批次4: 空间列表数据源（只展示 dashboard 创建的会话，30s 轮询）
  const loadWorkspaces = useCallback(() => { fetchWorkspaces() }, [fetchWorkspaces])

  useEffect(() => {
    loadWorkspaces()
    const timer = setInterval(loadWorkspaces, 30000)
    return () => clearInterval(timer)
  }, [loadWorkspaces])

  // 批次4 需求3/6: 点击空间 → 只进入该空间自己的历史对话（sessionKey 一一对应）
  const handleSelectWorkspace = (ws: Workspace) => {
    selectWorkspace(ws.id)
    switchSession(ws.id)
    if (isMobile) setSidebarOpen(false)
  }

  const currentWorkspace = workspaces.find(w => w.id === selectedWorkspaceId)

  return (
    <div className="h-full flex flex-col bg-[#161616]">
      {/* 顶部栏 */}
      <div className="flex-shrink-0 h-12 flex items-center justify-between px-5 border-b border-[#2c2c2c] bg-[#1e1e1e]">
        <div className="flex items-center gap-2 min-w-0">
          {/* G4: 会话侧栏开关 */}
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-[#262626] text-[#9a9a9a] transition-colors"
            title={sidebarOpen ? '收起会话列表' : '展开会话列表'}
          >
            {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeft className="w-4 h-4" />}
          </button>
          <Layers className="w-4 h-4 text-indigo-400 flex-shrink-0" />
          <span className="text-sm font-medium text-[#ececec] truncate max-w-[220px]">{currentWorkspace?.name ?? sessionName}</span>
          {wsConnected && (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 flex-shrink-0" />
          )}
        </div>
        <button
          onClick={() => refreshMessages()}
          disabled={loading}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-[#262626] text-[#9a9a9a] transition-colors disabled:opacity-50"
          title="刷新消息"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      <div className="flex-1 min-h-0 flex">
        {/* 批次4: 桌面侧栏（空间列表） */}
        {!isMobile && sidebarOpen && (
          <WorkspaceSidebar
            workspaces={workspaces}
            currentKey={sessionKey}
            onSelect={handleSelectWorkspace}
            onRefresh={loadWorkspaces}
            onNew={() => setShowCreateModal(true)}
          />
        )}

        {/* 批次4: 移动端侧栏（覆盖层） */}
        {isMobile && sidebarOpen && (
          <>
            <div className="fixed inset-0 z-30 bg-black/40" onClick={() => setSidebarOpen(false)} />
            <div className="fixed left-0 top-0 bottom-0 z-40 w-64 shadow-xl">
              <WorkspaceSidebar
                workspaces={workspaces}
                currentKey={sessionKey}
                onSelect={handleSelectWorkspace}
                onRefresh={loadWorkspaces}
                onNew={() => setShowCreateModal(true)}
                onClose={() => setSidebarOpen(false)}
              />
            </div>
          </>
        )}

        {/* 消息区域 */}
        <div className="flex-1 min-h-0 overflow-hidden">
          <MessageList messages={messages} loading={loading} sending={sending} />
        </div>
      </div>

      {/* 错误提示条 */}
      {error && (
        <div className="flex-shrink-0 px-5 py-2 bg-red-500/10 border-t border-red-500/20 text-xs text-red-400">
          {error}
        </div>
      )}

      {/* 输入区域 */}
      <div className="flex-shrink-0 border-t border-[#2c2c2c] bg-[#1e1e1e] px-5 py-4">
        <InputBar onSend={sendMessage} disabled={sending} sending={sending} />
      </div>

      {/* 批次4: 新建空间弹框 */}
      {showCreateModal && (
        <CreateWorkspaceModal
          onClose={() => setShowCreateModal(false)}
          onCreate={async (name) => {
            const ws = await createWorkspace(name)
            if (ws) {
              selectWorkspace(ws.id)
              switchSession(ws.id)
            }
            setShowCreateModal(false)
          }}
        />
      )}
    </div>
  )
}

/* ==================== 批次4: 空间列表侧栏（只展示 dashboard 创建的会话） ==================== */

function fmtSessionTime(ts?: number): string {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

function WorkspaceSidebar({ workspaces, currentKey, onSelect, onRefresh, onNew, onClose }: {
  workspaces: Workspace[]
  currentKey: string
  onSelect: (ws: Workspace) => void
  onRefresh: () => void
  onNew: () => void
  onClose?: () => void
}) {
  const [refreshing, setRefreshing] = useState(false)

  const handleRefresh = async () => {
    setRefreshing(true)
    try { await onRefresh() } finally { setRefreshing(false) }
  }

  return (
    <aside className="w-60 flex-shrink-0 flex flex-col bg-[#1e1e1e] border-r border-[#2c2c2c] min-h-0">
      {/* 侧栏头部：空间 + 刷新 + 新建 */}
      <div className="flex-shrink-0 h-12 flex items-center justify-between pl-4 pr-2 border-b border-[#2c2c2c]">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-indigo-400 flex-shrink-0" />
          <span className="text-[13px] font-semibold text-[#ececec]">空间</span>
          <span className="text-[10px] text-[#9a9a9a] bg-[#262626] rounded-full px-1.5 py-px flex-shrink-0">{workspaces.length}</span>
        </div>
        <div className="flex items-center">
          <button
            onClick={handleRefresh}
            className="p-1.5 rounded-lg hover:bg-[#262626] text-[#9a9a9a] transition-colors"
            title="刷新空间列表"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={onNew}
            className="p-1.5 rounded-lg hover:bg-[#262626] text-[#9a9a9a] transition-colors"
            title="新建空间"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[#262626] text-[#9a9a9a] transition-colors"
              title="关闭"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 空间列表 */}
      <div className="flex-1 min-h-0 overflow-y-auto py-2">
        {workspaces.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <Layers className="w-8 h-8 text-[#3a3a3a] mx-auto mb-3" />
            <p className="text-xs text-[#9a9a9a]">暂无空间</p>
            <p className="text-[10px] text-[#6e6e6e] mt-1">点击右上角 + 新建空间</p>
          </div>
        ) : (
          <div className="space-y-1 px-2">
            {workspaces.map(ws => {
              // 需求3/6: sessionKey 一一对应，active 判断用完整 sessionKey，绝不串会话
              const active = ws.sessionKey === currentKey
              return (
                <button
                  key={ws.id}
                  onClick={() => onSelect(ws)}
                  className={`relative w-full flex items-center gap-2.5 pl-2.5 pr-2 py-2 rounded-lg text-left transition-colors ${
                    active ? 'bg-indigo-500/10' : 'hover:bg-[#262626]'
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-indigo-500" />
                  )}
                  <span className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${active ? 'bg-indigo-500/20' : 'bg-[#262626]'}`}>
                    <Layers className={`w-3.5 h-3.5 flex-shrink-0 ${active ? 'text-indigo-300' : 'text-[#7f7f7f]'}`} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className={`block text-[13px] truncate ${active ? 'text-indigo-200 font-medium' : 'text-[#d6d6d6]'}`}>
                      {ws.name}
                    </span>
                    <span className="flex items-center gap-1 text-[10px] text-[#7f7f7f] mt-0.5">
                      <span className="flex-shrink-0">{fmtSessionTime(ws.updatedAt)}</span>
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* 底部提示 */}
      <div className="flex-shrink-0 px-4 py-2.5 text-[10px] text-[#6e6e6e] border-t border-[#2c2c2c]">
        共 {workspaces.length} 个空间 · 点击进入对应会话
      </div>
    </aside>
  )
}

/* ==================== 消息列表 ==================== */

function MessageList({ messages, loading, sending }: { messages: Message[]; loading: boolean; sending: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const shouldAutoScroll = useRef(true)

  useEffect(() => {
    if (shouldAutoScroll.current && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    }
  }, [messages, sending])

  const handleScroll = () => {
    if (containerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = containerRef.current
      shouldAutoScroll.current = scrollHeight - scrollTop - clientHeight < 80
    }
  }

  if (loading && messages.length === 0) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 className="w-5 h-5 text-[#6e6e6e] animate-spin" />
      </div>
    )
  }

  return (
    <div ref={containerRef} onScroll={handleScroll} className="h-full overflow-y-auto">
      <div className="px-6 py-4">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24">
            <div className="w-12 h-12 rounded-xl bg-[#1e1e1e] border border-[#2c2c2c] flex items-center justify-center mb-3">
              <Bot className="w-5 h-5 text-[#9a9a9a]" />
            </div>
            <p className="text-[13px] text-[#9a9a9a]">开始新的对话</p>
            <p className="text-[11px] text-[#6e6e6e] mt-1">选择左侧空间查看历史记录，或直接输入消息</p>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((msg, idx) => (
              <MessageItem key={`${msg.timestamp || idx}-${idx}`} message={msg} />
            ))}
          </div>
        )}
        
        {/* 发送中等待提示 */}
        {sending && (
          <div className="flex gap-2.5 mt-3">
            <div className="w-8 h-8 rounded-full bg-[#262626] border border-[#2c2c2c] flex items-center justify-center flex-shrink-0">
              <Bot className="w-3.5 h-3.5 text-indigo-300" />
            </div>
            <div className="flex items-center gap-1.5 py-2">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500/60 animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500/60 animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500/60 animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/* ==================== 单条消息 ==================== */

function MessageItem({ message }: { message: Message }) {
  const isUser = message.role === 'user'
  const textBlocks = message.content.filter(c => c.type === 'text')
  const thinkingBlocks = message.content.filter(c => c.type === 'thinking')
  const toolCalls = message.content.filter(c => c.type === 'toolCall')

  return (
    <div className={`flex gap-2.5 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
      {/* 头像 */}
      <div
        className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
          isUser
            ? 'bg-gradient-to-br from-indigo-500 to-violet-500'
            : 'bg-[#262626] border border-[#2c2c2c]'
        }`}
      >
        {isUser ? (
          <User className="w-3.5 h-3.5 text-white" />
        ) : (
          <Bot className="w-3.5 h-3.5 text-indigo-300" />
        )}
      </div>

      {/* 消息内容 */}
      <div className={`flex flex-col gap-1 max-w-[85%] min-w-0 ${isUser ? 'items-end' : 'items-start'}`}>
        {/* thinking 块 */}
        {thinkingBlocks.length > 0 && (
          <details className="w-full">
            <summary className="text-xs text-[#9a9a9a] cursor-pointer select-none hover:text-[#d6d6d6]">
              💭 思考过程
            </summary>
            <div className="mt-1 px-3 py-2 rounded-lg bg-[#1e1e1e] border border-[#2c2c2c] text-xs text-[#9a9a9a] whitespace-pre-wrap max-h-40 overflow-y-auto">
              {thinkingBlocks.map((b, i) => <div key={i}>{b.thinking}</div>)}
            </div>
          </details>
        )}

        {/* G6: toolCall 卡片 */}
        {toolCalls.map((tc, i) => (
          <ToolCallCard key={`tc-${i}`} call={tc as Extract<MessageContent, { type: 'toolCall' }>} />
        ))}

        {/* G6: 文本内容（markdown 渲染）+ 复制按钮 */}
        {textBlocks.map((block, i) => (
          <TextBubble key={i} text={block.text} isUser={isUser} />
        ))}

        {/* 时间戳 */}
        <span className="flex items-center gap-2 text-[10px] text-[#6e6e6e] px-1 mt-0.5">
          {message.timestamp && (
            <span>{new Date(message.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
          )}
          {message.model && <span>{message.model}</span>}
        </span>
      </div>
    </div>
  )
}

/* G6: 文本气泡 - markdown 渲染 + 复制按钮 */
function TextBubble({ text, isUser }: { text: string; isUser: boolean }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* 剪贴板不可用时静默 */ }
  }

  return (
    <div className="group relative">
      {/* 复制按钮（hover 显示） */}
      <button
        onClick={handleCopy}
        title={copied ? '已复制' : '复制内容'}
        className={`absolute -top-1.5 ${isUser ? '-left-1.5' : '-right-1.5'} w-5 h-5 rounded bg-[#262626] border border-[#2c2c2c] text-[#7f7f7f] hover:text-[#b8b8b8] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10`}
      >
        {copied ? <Check className="w-2.5 h-2.5 text-emerald-500" /> : <Copy className="w-2.5 h-2.5" />}
      </button>

      <div
        className={`px-3.5 py-2.5 rounded-2xl text-[13px] leading-5 break-words overflow-x-auto ${
          isUser
            ? 'bg-indigo-600 text-white rounded-tr-sm'
            : 'bg-[#1e1e1e] border border-[#2c2c2c] text-[#d6d6d6] rounded-tl-sm'
        }`}
      >
        <div
          className="markdown-body"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }}
        />
        <style>{`
          .markdown-body { font-size: 13px; line-height: 1.6; }
          .markdown-body > *:first-child { margin-top: 0 !important; }
          .markdown-body > *:last-child { margin-bottom: 0 !important; }
          .markdown-body p { margin: 0.35em 0; }
          .markdown-body ul, .markdown-body ol { padding-left: 1.1em; margin: 0.35em 0; }
          .markdown-body li { margin: 0.12em 0; }
          .markdown-body li::marker { font-size: 0.7em; color: #6e6e6e; }
          .markdown-body h1 { font-size: 1.2em; font-weight: 600; margin: 0.55em 0 0.3em; }
          .markdown-body h2 { font-size: 1.1em; font-weight: 600; margin: 0.45em 0 0.25em; }
          .markdown-body h3, .markdown-body h4 { font-size: 1em; font-weight: 600; margin: 0.35em 0 0.2em; }
          .markdown-body code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.92em; background: rgba(99,102,241,0.14); padding: 0.1em 0.35em; border-radius: 4px; color: #c7c7ff; }
          .markdown-body pre { background: #161616; padding: 0.55em; border-radius: 8px; overflow-x: auto; margin: 0.35em 0; border: 1px solid #2c2c2c; }
          .markdown-body pre code { background: transparent; padding: 0; color: #d6d6d6; }
          .markdown-body blockquote { border-left: 2px solid #6366f1; padding-left: 0.7em; margin: 0.35em 0; color: #9a9a9a; }
          .markdown-body a { color: #818cf8; text-decoration: none; }
          .markdown-body a:hover { text-decoration: underline; }
          .markdown-body table { border-collapse: collapse; font-size: 0.92em; }
          .markdown-body th, .markdown-body td { border: 1px solid #2c2c2c; padding: 0.3em 0.55em; }
          .markdown-body th { background: #1e1e1e; }
        `}</style>
      </div>
    </div>
  )
}

/* G6: 工具调用卡片 */
function ToolCallCard({ call }: { call: Extract<MessageContent, { type: 'toolCall' }> }) {
  const [expanded, setExpanded] = useState(false)
  const argsText = JSON.stringify(call.arguments, null, 2)
  const argPreview = JSON.stringify(call.arguments)?.slice(0, 80)

  return (
    <div className="w-full max-w-[560px] rounded-xl border border-indigo-500/30 bg-indigo-500/10 overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-indigo-500/10 transition-colors text-left"
      >
        <span className="w-5 h-5 rounded bg-indigo-500/20 flex items-center justify-center flex-shrink-0">
          <Wrench className="w-2.5 h-2.5 text-indigo-300" />
        </span>
        <span className="text-[11px] font-medium text-indigo-200 flex-shrink-0">调用工具</span>
        <code className="text-[11px] text-indigo-300 bg-indigo-500/20 rounded px-1 py-0.5 flex-shrink-0">{call.name}</code>
        <span className="text-[10px] text-indigo-300 truncate flex-1 min-w-0 ml-1">{argPreview}</span>
        {expanded ? (
          <ChevronDown className="w-3 h-3 text-indigo-300 flex-shrink-0" />
        ) : (
          <ChevronRight className="w-3 h-3 text-indigo-300 flex-shrink-0" />
        )}
      </button>
      {expanded && (
        <pre className="mx-2.5 mb-2.5 p-2 rounded-lg bg-[#262626] border border-indigo-500/30 text-[11px] text-[#b8b8b8] whitespace-pre-wrap max-h-48 overflow-y-auto">
          {argsText}
        </pre>
      )}
    </div>
  )
}

/* ==================== 输入栏 ==================== */

function InputBar({ onSend, disabled, sending }: { onSend: (text: string) => void; disabled: boolean; sending: boolean }) {
  const [input, setInput] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const handleSend = () => {
    if (!input.trim() || disabled || sending) return
    onSend(input.trim())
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
    el.style.height = Math.min(el.scrollHeight, 120) + 'px'
  }

  return (
    <div className="flex items-end gap-2">
      <textarea
        ref={textareaRef}
        value={input}
        onChange={handleInput}
        onKeyDown={handleKeyDown}
        placeholder="输入消息..."
        disabled={disabled}
        rows={1}
        className="flex-1 px-3.5 py-2 rounded-xl border border-[#2c2c2c] bg-[#161616] text-[13px] text-[#d6d6d6] placeholder-[#6e6e6e] focus:outline-none focus:border-indigo-500/60 focus:bg-[#1e1e1e] transition-all resize-none"
        style={{ minHeight: '36px', maxHeight: '120px' }}
      />
      <button
        onClick={handleSend}
        disabled={disabled || sending || !input.trim()}
        className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center hover:bg-indigo-500 hover:shadow-lg hover:shadow-indigo-500/25 transition-all disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:shadow-none flex-shrink-0"
      >
        {sending ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Send className="w-4 h-4" />
        )}
      </button>
    </div>
  )
}
