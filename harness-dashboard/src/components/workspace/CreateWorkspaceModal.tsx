/**
 * CreateWorkspaceModal — 新建工作空间弹框（批次4 共享组件，深色灰黑风格）
 * 
 * 用于：TaskCreatePanel（发送时无空间自动弹出）、ChatPanel（侧栏新建入口）
 */

import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

export default function CreateWorkspaceModal({
  onClose,
  onCreate,
}: {
  onClose: () => void
  onCreate: (name: string) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const handleSubmit = async () => {
    const trimmed = name.trim()
    if (!trimmed || submitting) return
    setSubmitting(true)
    try {
      await onCreate(trimmed)
    } finally {
      setSubmitting(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSubmit()
    } else if (e.key === 'Escape') {
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="w-96 rounded-[var(--chat-radius-lg)] shadow-2xl border border-[var(--ui-border-strong)] bg-[var(--ui-bg-elevated)] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题 */}
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-[16px] font-semibold text-[var(--ui-text-primary)]">新建工作空间</h3>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--ui-text-tertiary)] hover:bg-[var(--ui-border-subtle-2)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 输入框 */}
        <div className="mb-4">
          <label className="block text-[14px] text-[var(--ui-text-tertiary)] mb-1.5">工作空间名称</label>
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="请输入工作空间名称"
            className="w-full px-3 py-2.5 rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-bg-muted)] text-[14px] text-[var(--ui-text-primary)] outline-none focus:border-indigo-400 transition-colors placeholder-[var(--ui-text-muted)]"
          />
        </div>

        {/* 按钮 */}
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-[14px] text-[var(--ui-text-body)] hover:bg-[var(--ui-border-subtle-2)] transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={!name.trim() || submitting}
            className="px-4 py-2 rounded-lg text-[14px] bg-indigo-600 text-white hover:bg-indigo-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {submitting ? '创建中…' : '创建'}
          </button>
        </div>
      </div>
    </div>
  )
}
