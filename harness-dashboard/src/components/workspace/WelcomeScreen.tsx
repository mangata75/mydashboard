/**
 * WelcomeScreen — dsh 风格极简首页
 *
 * 中央大输入、大量留白、小字号、弱边框
 *
 * 需求1/2: 发送时检查工作空间
 * - 已选工作空间 → 跳转该空间历史对话框并发送（sessionKey 一一对应）
 * - 未选工作空间 → 弹出创建空间弹框，创建后发新会话
 */

import { useState } from 'react'
import { Sparkles, Send, Plus, ChevronDown, Layers } from 'lucide-react'
import { useSceneStore } from '@/stores/sceneStore'
import { useChatStore } from '@/stores/chatStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import CreateWorkspaceModal from './CreateWorkspaceModal'

export default function WelcomeScreen() {
  const [input, setInput] = useState('')
  const [showTools, setShowTools] = useState(false)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [pendingSend, setPendingSend] = useState('')
  const setScene = useSceneStore((s) => s.setScene)
  const { switchSession, switchToSession, sendMessage, sending } = useChatStore()
  const { selectedWorkspaceId, workspaces, createWorkspace, selectWorkspace } = useWorkspaceStore()

  /**
   * 需求1/2: 发送入口 — 检查工作空间
   */
  const handleSend = async () => {
    const text = input.trim()
    if (!text || sending) return

    // 需求1: 已选工作空间 → 跳转空间历史对话框并发送
    if (selectedWorkspaceId) {
      const ws = workspaces.find((w) => w.id === selectedWorkspaceId)
      if (ws) {
        // 2026-09-29 迁移：旧 legacy 空间 → workbench 会话（专家团可用）
        switchToSession(`agent:main:workbench:${ws.name}`, `空间·${ws.name}`)
      } else {
        switchSession(selectedWorkspaceId)
      }
      await sendMessage(text)
      setInput('')
      setScene('chat')
      return
    }

    // 需求2: 未选工作空间 → 弹出创建空间弹框
    setPendingSend(text)
    setShowCreateModal(true)
  }

  /**
   * 需求2: 创建空间成功 → 选中 + 切换到新会话 + 发送暂存消息
   */
  const handleCreateAndSend = async (name: string) => {
    const ws = await createWorkspace(name)
    if (ws) {
      selectWorkspace(ws.id)
      switchSession(ws.id)
      if (pendingSend) {
        await sendMessage(pendingSend)
        setPendingSend('')
      }
      setInput('')
      setShowCreateModal(false)
      setScene('chat')
    }
  }

  const selectedName = workspaces.find((w) => w.id === selectedWorkspaceId)?.name || '未选择'

  return (
    <div className="h-full flex flex-col items-center justify-center bg-white px-6">
      <div className="w-full max-w-[720px] flex flex-col items-center">
        {/* 标题区 */}
        <div className="flex items-center gap-2 mb-3">
          <Sparkles className="w-5 h-5 text-indigo-600" />
          <h1 className="text-[16px] font-semibold tracking-tight text-[var(--ui-text-primary)]">探索未至之境</h1>
          <span className="px-1.5 py-px rounded text-[11px] font-medium text-indigo-600 bg-indigo-50 border border-indigo-100">Beta</span>
        </div>

        <p className="text-[13px] text-[var(--ui-text-quaternary)] mb-6">选择一个工作区，开始你的任务</p>

        {/* 选择行 */}
        <div className="flex items-center gap-2 mb-3">
          <button
            onClick={() => setScene('new-task')}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--ui-border)] bg-white text-[11px] text-[var(--ui-text-body)] hover:border-[var(--ui-border-strong)] hover:text-[var(--ui-text-primary)] transition-colors"
          >
            <Layers className="w-3 h-3" />
            <span className="truncate max-w-[120px]">{selectedName}</span>
            <span className="text-[11px] text-[var(--ui-text-quaternary)]">({workspaces.length})</span>
          </button>

          <button className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--ui-border)] bg-white text-[11px] text-[var(--ui-text-body)] hover:border-[var(--ui-border-strong)] hover:text-[var(--ui-text-primary)] transition-colors">
            <span>标准模式</span>
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>

        {/* 输入卡片 */}
        <div className="w-full bg-white rounded-[var(--chat-radius-lg)] border border-[var(--ui-border)] shadow-sm shadow-black/[0.02] focus-within:border-indigo-300 focus-within:shadow-md focus-within:shadow-indigo-500/5 transition-all">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
            placeholder={selectedWorkspaceId ? "输入你想做的事..." : "选择或创建工作区后开始..."}
            className="w-full px-4 pt-3 pb-2 bg-transparent text-[13px] text-[var(--ui-text-primary)] placeholder-[var(--ui-border-max)] focus:outline-none resize-none"
            style={{ minHeight: '80px', maxHeight: '220px' }}
            rows={2}
          />

          <div className="flex items-center justify-between px-3 pb-3">
            <div className="relative">
              <button
                onClick={() => setShowTools(!showTools)}
                className="w-7 h-7 flex items-center justify-center rounded-lg border border-[var(--ui-border)] text-[var(--ui-text-quaternary)] hover:border-[var(--ui-border-strong)] hover:text-[var(--ui-text-body)] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              {showTools && (
                <div className="absolute left-0 bottom-full mb-1.5 w-32 bg-white rounded-xl border border-[var(--ui-border)] shadow-lg shadow-black/[0.04] py-1 z-20">
                  <button
                    onClick={() => { setShowTools(false); setScene('new-task') }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] text-[var(--ui-text-body)] hover:bg-[var(--ui-bg-muted)] transition-colors text-left"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>技能领域</span>
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={handleSend}
              disabled={!input.trim() || sending}
              className="w-8 h-8 rounded-full bg-indigo-600 text-white flex items-center justify-center hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 底部提示 */}
        <p className="mt-3 text-[11px] text-[var(--ui-border-max)]">按 Enter 发送，Shift + Enter 换行</p>
      </div>

      {/* 需求2: 未选工作空间 → 创建空间弹框 */}
      {showCreateModal && (
        <CreateWorkspaceModal
          onClose={() => {
            setShowCreateModal(false)
            setPendingSend('')
          }}
          onCreate={handleCreateAndSend}
        />
      )}
    </div>
  )
}
