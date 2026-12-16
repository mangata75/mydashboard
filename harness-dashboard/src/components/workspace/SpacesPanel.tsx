/**
 * SpacesPanel — 空间列表面板（需求4/5）
 *
 * 需求5: 点击空间跳转当前对应会话的历史记录，不能选择其他的会话
 * 需求10: 只展示选中的工作空间内容
 */

import { useEffect } from 'react'
import { Layers, MessageSquare, ChevronRight, Plus } from 'lucide-react'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { useChatStore } from '@/stores/chatStore'
import { useSceneStore } from '@/stores/sceneStore'
import { notifyDshSpacesChanged } from '@/lib/dshBridge'
import CreateWorkspaceModal from './CreateWorkspaceModal'
import { useState } from 'react'

export default function SpacesPanel() {
  const { workspaces, selectedWorkspaceId, fetchWorkspaces, selectWorkspace } = useWorkspaceStore()
  const { switchSession, switchToSession } = useChatStore()
  const setScene = useSceneStore((s) => s.setScene)
  const [showCreateModal, setShowCreateModal] = useState(false)
  // 工作台（workbench）空间 — 新旧空间都展示
  const [wbSpaces, setWbSpaces] = useState<{ name: string; taskCount: number; kind?: string; sessionKey?: string }[]>([])

  useEffect(() => {
    fetchWorkspaces()
  }, [fetchWorkspaces])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const apiBase = window.location.pathname.match(/^(\/[a-f0-9]{64})/) ? window.location.pathname.match(/^(\/[a-f0-9]{64})/)![1] + '/api' : '/api'
        const res = await fetch(`${apiBase}/workbench/spaces`, { credentials: 'include' })
        if (res.ok) {
          const data = await res.json()
          if (alive) setWbSpaces(data.spaces || [])
        }
      } catch { /* 静默 */ }
    })()
    return () => { alive = false }
  }, [])

  /**
   * 需求5: 点击空间 → 跳转对应会话历史记录
   * 不能选择其他会话（每个空间一一对应一个 sessionKey）
   * 2026-09-29 迁移：旧 legacy workspace 空间统一切到 workbench 会话（agent:main:workbench:<name>）
   */
  const handleSelectSpace = (wsId: string) => {
    const ws = workspaces.find(w => w.id === wsId)
    if (ws) {
      // 已迁移为 workbench 空间 → 走专家团可用链路
      switchToSession(`agent:main:workbench:${ws.name}`, `空间·${ws.name}`)
      setScene('chat')
      return
    }
    selectWorkspace(wsId)
    switchSession(wsId)
    setScene('chat')
  }

  /** 点击 workbench 空间 → agent:main:workbench:<name> 会话（可编排专家团） */
  const handleSelectWbSpace = (name: string) => {
    switchToSession(`agent:main:workbench:${name}`, `空间·${name}`)
    setScene('chat')
  }

  const handleCreateAndSelect = async (name: string) => {
    // 统一新建走新路径（workbench 空间，会话 agent:main:workbench:{name}）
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
        setWbSpaces(prev => [...prev, { name, taskCount: 0, kind: 'workbench' }])
        setShowCreateModal(false)
        switchToSession(`agent:main:workbench:${name}`, `空间·${name}`)
        setScene('chat')
      }
    } catch { /* 静默 */ }
  }

  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="max-w-2xl mx-auto px-8 py-10">
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-indigo-600" />
            <h1 className="text-[16px] font-semibold tracking-tight text-[var(--ui-text-primary)]">空间</h1>
            <span className="text-[11px] text-[var(--ui-text-quaternary)] bg-[var(--ui-bg-elevated)] rounded-full px-1.5 py-px">{workspaces.length}</span>
          </div>
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--ui-border)] bg-white text-[11px] text-[var(--ui-text-body)] hover:border-indigo-300 hover:text-indigo-600 transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>新建空间</span>
          </button>
        </div>
        <p className="text-[13px] text-[var(--ui-text-quaternary)] mb-8">点击空间进入对应会话历史记录</p>

        {/* 空间列表 */}
        {workspaces.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 rounded-xl border border-dashed border-[var(--ui-border-strong)]">
            <Layers className="w-8 h-8 text-[var(--ui-border-heavy)] mb-3" />
            <p className="text-[13px] text-[var(--ui-text-tertiary)]">暂无空间</p>
            <p className="text-[11px] text-[var(--ui-text-quaternary)] mt-1">点击右上角新建空间开始</p>
          </div>
        ) : (
          <div className="space-y-1">
            {workspaces.map((ws) => {
              const isSelected = selectedWorkspaceId === ws.id
              return (
                <button
                  key={ws.id}
                  onClick={() => handleSelectSpace(ws.id)}
                  className={`group w-full flex items-center gap-3 px-3 py-3 rounded-lg transition-colors border ${
                    isSelected
                      ? 'bg-indigo-50/50 border-indigo-200'
                      : 'border-transparent hover:bg-[var(--ui-bg-subtle)] hover:border-[var(--ui-border)]'
                  }`}
                >
                  <span className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
                    isSelected ? 'bg-indigo-100' : 'bg-[var(--ui-bg-elevated)]'
                  }`}>
                    <MessageSquare className={`w-4 h-4 ${isSelected ? 'text-indigo-600' : 'text-[var(--ui-text-tertiary)]'}`} />
                  </span>
                  <div className="flex-1 min-w-0 text-left">
                    <div className={`text-[13px] truncate ${isSelected ? 'text-indigo-700 font-medium' : 'text-[var(--ui-text-primary)] font-medium'}`}>
                      {ws.name}
                    </div>
                    <div className="text-[11px] text-[var(--ui-text-quaternary)] mt-0.5">
                      {ws.sessionKey.slice(0, 40)}...
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--ui-border-heavy)] group-hover:text-[var(--ui-text-quaternary)] transition-colors" />
                </button>
              )
            })}
          </div>
        )}

        {/* 工作台（workbench）空间 — 统一并入工作区列表（legacy 旧空间已在上方展示） */}
        {wbSpaces.filter((sp) => sp.kind !== 'legacy').map((sp) => (
          <button
            key={sp.name}
            onClick={() => handleSelectWbSpace(sp.name)}
            className="group w-full flex items-center gap-3 px-3 py-3 rounded-lg transition-colors border border-transparent hover:bg-[var(--ui-bg-subtle)] hover:border-[var(--ui-border)] mt-1"
          >
            <span className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 bg-indigo-50">
              <Layers className="w-4 h-4 text-indigo-600" />
            </span>
            <div className="flex-1 min-w-0 text-left">
              <div className="text-[13px] font-medium text-[var(--ui-text-primary)] truncate">{sp.name}</div>
              <div className="text-[11px] text-[var(--ui-text-quaternary)] mt-0.5">{sp.taskCount} 个任务 · 可编排专家团</div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--ui-border-heavy)] group-hover:text-[var(--ui-text-quaternary)] transition-colors" />
          </button>
        ))}
      </div>

      {showCreateModal && (
        <CreateWorkspaceModal
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreateAndSelect}
        />
      )}
    </div>
  )
}
