/**
 * WorkbuddySidebar - dsh 风格极简侧边栏
 *
 * 侧边栏功能 = 新建任务、项目、专家技能、资料库 + 工作区会话列表
 * 点击工作区 → 跳转当前对应会话历史记录
 * 已按用户要求移除：WorkBuddy logo 栏位、新会话栏位、空间导航栏位
 */

import {
  MessageSquare, FolderKanban, Plus, Sparkles, User,
  ChevronDown, ChevronRight, MoreHorizontal, Library, Workflow, Puzzle,
} from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import { useSceneStore } from '@/stores/sceneStore'
import { notifyDshSpacesChanged } from '@/lib/dshBridge'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { useChatStore } from '@/stores/chatStore'

interface NavItem {
  id: string
  label: string
  icon: typeof MessageSquare
  scene?: 'welcome' | 'new-task' | 'chat' | 'dev' | 'monitor' | 'experts' | 'library' | 'spaces' | 'workbench' | 'workflow' | 'plugins'
  badge?: string
}

// 侧边栏功能项（含"工作台"）
const navItems: NavItem[] = [
  { id: 'new-task', label: '新建任务', icon: Plus, scene: 'new-task' },
  { id: 'dev', label: '项目', icon: FolderKanban, scene: 'dev' },
  { id: 'experts', label: '专家技能', icon: Sparkles, scene: 'experts' },
  { id: 'library', label: '资料库', icon: Library, scene: 'library' },
  { id: 'workflow', label: '工作流', icon: Workflow, scene: 'workflow' },
  { id: 'plugins', label: '插件', icon: Puzzle, scene: 'plugins' },
]

export default function WorkbuddySidebar() {
  const currentScene = useSceneStore((s) => s.currentScene)
  const setScene = useSceneStore((s) => s.setScene)

  const handleClick = (item: NavItem) => {
    // dsh 是父页时，「插件」路由到 dsh 的插件管理（dsh 实际安装/启停的那些插件）
    if (item.scene === 'plugins' && window.parent !== window) {
      window.parent.postMessage({ type: 'dsh:open-plugins' }, '*')
      return
    }
    if (item.scene) setScene(item.scene)
  }

  return (
    <div className="w-[85vw] max-w-[248px] md:w-56 flex-shrink-0 h-full flex flex-col bg-[var(--ui-bg-subtle)] border-r border-[var(--ui-border)]">
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
        {/* 导航 — 已移除 WorkBuddy logo / 新会话按钮 / 空间栏位 */}
        <div className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = currentScene === item.id || (item.id === 'dev' && currentScene === 'dev')
            return (
              <button
                key={item.id}
                onClick={() => handleClick(item)}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-md transition-colors text-[13px] ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-700 font-medium'
                    : 'text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-hover)] hover:text-[var(--ui-text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span className="flex-1 text-left truncate">{item.label}</span>
              </button>
            )
          })}
        </div>

        {/* 空间快捷区 — 需求5: 点击跳转对应会话 */}
        <SpacesSection />
      </div>

      {/* 底部用户 */}
      <div className="flex-shrink-0 px-3 py-2 border-t border-[var(--ui-border)]">
        <div className="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-[var(--ui-bg-hover)] transition-colors cursor-pointer">
          <div className="w-6 h-6 rounded-full bg-[var(--ui-accent)] flex items-center justify-center text-white text-[13px] font-bold">
            <User className="w-3 h-3" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-medium text-[var(--ui-text-primary)] truncate">思超</div>
          </div>
          <ChevronDown className="w-3 h-3 text-[var(--ui-text-quaternary)]" />
        </div>
      </div>
    </div>
  )
}


/* ==================== 空间栏区域 ==================== */

function SpacesSection() {
  const { workspaces, selectedWorkspaceId, fetchWorkspaces, selectWorkspace, renameWorkspace } = useWorkspaceStore()
  const { switchSession, switchToSession, sessionKey } = useChatStore()
  const setScene = useSceneStore((s) => s.setScene)
  const [expanded, setExpanded] = useState(true)
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetchWorkspaces()
  }, [fetchWorkspaces])

  // 工作台（workbench）空间：/api/workbench/spaces → agent:main:workbench:<name> 会话
  const [wbSpaces, setWbSpaces] = useState<{ name: string; taskCount: number; kind?: string; sessionKey?: string }[]>([])
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const m = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
        // 反代子路径部署（/wb/* → dashboard）时 API 也在 /wb 下，否则 /api 会被父页(dsh)吃掉
        const apiBase = m ? m[1] + '/api' : (window.location.pathname.startsWith('/wb') ? '/wb/api' : '/api')
        const res = await fetch(`${apiBase}/workbench/spaces`, { credentials: 'include' })
        if (res.ok) {
          const data = await res.json()
          if (alive) setWbSpaces(data.spaces || [])
        }
      } catch { /* 静默 */ }
    })()
    return () => { alive = false }
  }, [])

  // 点击 workbench 空间 → 切到 agent:main:workbench:<name> 会话（可编排专家团）
  const handleSelectWbSpace = (name: string) => {
    switchToSession(`agent:main:workbench:${name}`, `空间·${name}`)
    setScene('chat')
  }

  useEffect(() => {
    if (!menuOpenId) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpenId(null)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [menuOpenId])

  const handleRename = (id: string, currentName: string) => {
    setRenamingId(id)
    setRenameValue(currentName)
    setMenuOpenId(null)
  }

  const handleRenameSubmit = (id: string) => {
    const trimmed = renameValue.trim()
    if (trimmed) {
      renameWorkspace(id, trimmed)
    }
    setRenamingId(null)
    setRenameValue('')
  }

  /** 删除统一走新路径 /api/workbench/spaces/:name（legacy 与 workbench 均由 server 处理） */
  const handleDelete = async (name: string) => {
    try {
      const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
      const apiBase = match ? match[1] + '/api' : (window.location.pathname.startsWith('/wb') ? '/wb/api' : '/api')
      const res = await fetch(`${apiBase}/workbench/spaces/${encodeURIComponent(name)}`, { method: 'DELETE', credentials: 'include' })
      if (res.ok) {
        notifyDshSpacesChanged()
        // 重新拉取最新列表（server 记录已删）
        fetchWorkspaces()
        setWbSpaces(prev => prev.filter(s => s.name !== name))
      }
    } catch { /* 静默 */ }
    setMenuOpenId(null)
  }

  /**
   * 需求5: 点击空间 → 跳转对应会话历史记录
   * 需求10: 只展示选中空间内容，不展示其他 list
   * 2026-09-29 迁移：旧 legacy 空间统一切到 workbench 会话（专家团可用）
   */
  const handleSelectSpace = (wsId: string) => {
    const ws = workspaces.find(w => w.id === wsId)
    if (ws) {
      switchToSession(`agent:main:workbench:${ws.name}`, `空间·${ws.name}`)
      setScene('chat')
      return
    }
    selectWorkspace(wsId)
    switchSession(wsId)
    setScene('chat')
  }

  return (
    <div>
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-1.5 px-1 py-1 text-[13px] font-medium tracking-wide text-[var(--ui-text-quaternary)] hover:text-[var(--ui-text-tertiary)] transition-colors"
      >
        <span>工作区</span>
        <span className="text-[13px] text-[var(--ui-text-quaternary)] bg-[var(--ui-bg-hover)] rounded-full px-1.5 py-px">{workspaces.length + wbSpaces.filter((s) => s.kind !== 'legacy').length}</span>
        <ChevronRight
          className={`w-3 h-3 ml-auto transition-transform duration-200 ${
            expanded ? 'rotate-90' : ''
          }`}
        />
      </button>

      {expanded && (
        <div className="mt-1 space-y-0.5">
          {workspaces.map((ws) => (
            <div
              key={ws.id}
              className={`group relative flex items-center rounded-md transition-colors ${
                selectedWorkspaceId === ws.id
                  ? 'bg-[var(--ui-accent-soft-2)]'
                  : 'hover:bg-[var(--ui-bg-hover)]'
              }`}
            >
              {renamingId === ws.id ? (
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={() => handleRenameSubmit(ws.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRenameSubmit(ws.id)
                    if (e.key === 'Escape') {
                      setRenamingId(null)
                      setRenameValue('')
                    }
                  }}
                  className="flex-1 mx-1 px-2 py-1 text-[13px] bg-white border border-[var(--ui-border-heavy-2)] rounded outline-none focus:border-indigo-500"
                />
              ) : (
                <button
                  onClick={() => handleSelectSpace(ws.id)}
                  className="flex-1 flex items-center gap-2 px-2 py-1.5 text-[13px] min-w-0"
                >
                  <span className={`flex-1 text-left truncate ${
                    selectedWorkspaceId === ws.id ? 'text-[var(--ui-text-primary)] font-medium' : 'text-[var(--ui-text-body)]'
                  }`}>{ws.name}</span>
                </button>
              )}

              {renamingId !== ws.id && (
                <div className="relative flex-shrink-0 pr-0.5" ref={menuOpenId === ws.id ? menuRef : undefined}>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      setMenuOpenId(menuOpenId === ws.id ? null : ws.id)
                    }}
                    className={`w-5 h-5 rounded flex items-center justify-center transition-opacity ${
                      menuOpenId === ws.id
                        ? 'opacity-100 text-[var(--ui-text-body)]'
                        : 'opacity-0 group-hover:opacity-100 text-[var(--ui-text-quaternary)]'
                    }`}
                  >
                    <MoreHorizontal className="w-3 h-3" />
                  </button>

                  {menuOpenId === ws.id && (
                    <div className="absolute right-0 top-full mt-1 w-24 bg-white rounded-lg border border-[var(--ui-border)] shadow-lg py-1 z-50">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          handleRename(ws.id, ws.name)
                        }}
                        className="w-full flex items-center gap-1.5 px-2.5 py-1 text-[13px] text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-hover)] transition-colors"
                      >
                        <PencilIcon className="w-3 h-3" />
                        <span>重命名</span>
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          handleDelete(ws.name)
                        }}
                        className="w-full flex items-center gap-1.5 px-2.5 py-1 text-[13px] text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <TrashIcon className="w-3 h-3" />
                        <span>删除</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          {/* 工作台（workbench）空间 — 统一并入「工作区」单组（legacy 旧空间已在上方 workspaces 展示） */}
          {wbSpaces.filter((sp) => sp.kind !== 'legacy').map((sp) => {
            // 2026-10-08：sessionKey 已统一小写（chatStore.switchToSession 归一化），此处对比同步小写
            const isCur = sessionKey === `agent:main:workbench:${sp.name.toLowerCase()}`
            return (
            <div
              key={sp.name}
              className={`group relative flex items-center rounded-md transition-colors ${isCur ? 'bg-[var(--ui-accent-soft-2)]' : 'hover:bg-[var(--ui-bg-hover)]'}`}
            >
              <button
                onClick={() => handleSelectWbSpace(sp.name)}
                className="flex-1 flex items-center gap-2 px-2 py-1.5 text-[13px] min-w-0"
              >
                <span className={`flex-1 text-left truncate ${isCur ? 'text-[var(--ui-text-primary)] font-medium' : 'text-[var(--ui-text-body)]'}`}>{sp.name}</span>
              </button>
              <div className="relative flex-shrink-0 pr-0.5" ref={menuOpenId === sp.name ? menuRef : undefined}>
                <button
                  onClick={(e) => { e.stopPropagation(); setMenuOpenId(menuOpenId === sp.name ? null : sp.name) }}
                  className={`w-5 h-5 rounded flex items-center justify-center transition-opacity ${
                    menuOpenId === sp.name ? 'opacity-100 text-[var(--ui-text-body)]' : 'opacity-0 group-hover:opacity-100 text-[var(--ui-text-quaternary)]'
                  }`}
                >
                  <MoreHorizontal className="w-3 h-3" />
                </button>
                {menuOpenId === sp.name && (
                  <div className="absolute right-0 top-full mt-1 w-24 bg-white rounded-lg border border-[var(--ui-border)] shadow-lg py-1 z-50">
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(sp.name) }}
                      className="w-full flex items-center gap-1.5 px-2.5 py-1 text-[13px] text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <TrashIcon className="w-3 h-3" />
                      <span>删除</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
            )
          })}
        </div>
      )}
    </div>
  )
}


/* ==================== 图标组件 ==================== */

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
    </svg>
  )
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  )
}
