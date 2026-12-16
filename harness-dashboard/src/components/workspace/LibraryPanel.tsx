/**
 * LibraryPanel — 资料库面板（需求4）
 * dsh 极简风格占位面板
 */

import { Library, FolderOpen, FileText, Upload } from 'lucide-react'

export default function LibraryPanel() {
  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="max-w-3xl mx-auto px-8 py-10">
        <div className="flex items-center gap-2 mb-1">
          <Library className="w-5 h-5 text-indigo-600" />
          <h1 className="text-[16px] font-semibold tracking-tight text-[var(--ui-text-primary)]">资料库</h1>
        </div>
        <p className="text-[13px] text-[var(--ui-text-quaternary)] mb-8">管理你的文件和知识库</p>

        {/* 快捷操作 */}
        <div className="grid grid-cols-2 gap-3 mb-8">
          <button className="flex flex-col items-center gap-2 py-6 rounded-xl border border-[var(--ui-border)] hover:border-indigo-200 hover:bg-indigo-50/30 transition-all">
            <Upload className="w-5 h-5 text-[var(--ui-text-tertiary)]" />
            <span className="text-[13px] text-[var(--ui-text-body)]">上传文件</span>
          </button>
          <button className="flex flex-col items-center gap-2 py-6 rounded-xl border border-[var(--ui-border)] hover:border-indigo-200 hover:bg-indigo-50/30 transition-all">
            <FolderOpen className="w-5 h-5 text-[var(--ui-text-tertiary)]" />
            <span className="text-[13px] text-[var(--ui-text-body)]">新建文件夹</span>
          </button>
        </div>

        {/* 文件列表 */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <FileText className="w-3.5 h-3.5 text-[var(--ui-text-tertiary)]" />
            <span className="text-[13px] font-medium text-[var(--ui-text-tertiary)] tracking-wide">最近文件</span>
          </div>
          <div className="flex items-center justify-center py-12 rounded-lg border border-dashed border-[var(--ui-border-strong)]">
            <p className="text-[13px] text-[var(--ui-text-quaternary)]">暂无文件，上传文件后将显示在此处</p>
          </div>
        </div>
      </div>
    </div>
  )
}
