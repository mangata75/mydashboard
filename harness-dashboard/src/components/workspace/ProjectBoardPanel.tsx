/**
 * ProjectBoardPanel — 开发场景项目看板
 *
 * 展示 workspace 下的项目列表（复用 /api/projects），
 * 点击项目查看文件树 / CHANGELOG 详情（/api/projects/:name）。
 * 浅色风格，与 ChatPanel / WelcomeScreen 一致。
 */

import { useEffect, useMemo, useState } from 'react'
import {
  FolderKanban, File, Folder, ChevronRight, Loader2,
  GitBranch, Package, RefreshCw,
} from 'lucide-react'

interface Project {
  name: string
  description: string
  fileCount: number
  hasPackageJson: boolean
  hasGit: boolean
  isSpecial: boolean
}

interface TreeNode {
  name: string
  type: 'file' | 'dir'
  children?: TreeNode[]
}

interface ProjectDetail {
  name: string
  description: string
  tree: TreeNode[]
  hasChangelog: boolean
  changelog: string | null
  isSpecial?: boolean
}

function getApiBase(): string {
  const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
  return match ? match[1] + '/api' : '/wb/api'
}

/* ==================== 文件树（目录默认折叠） ==================== */

function TreeView({ nodes, depth = 0 }: { nodes: TreeNode[]; depth?: number }) {
  const allKeys = useMemo(() => {
    const keys = new Set<string>()
    const walk = (list: TreeNode[], d: number) => {
      list.forEach((n, i) => {
        const k = `${d}-${i}-${n.name}`
        if (n.type === 'dir') keys.add(k)
        if (n.children) walk(n.children, d + 1)
      })
    }
    walk(nodes, 0)
    return keys
  }, [nodes])

  const [collapsed, setCollapsed] = useState<Set<string>>(allKeys)

  const toggle = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <ul className="space-y-px">
      {nodes.map((node, i) => {
        const key = `${depth}-${i}-${node.name}`
        const isDir = node.type === 'dir'
        const isCollapsed = collapsed.has(key)
        return (
          <li key={key}>
            <button
              onClick={() => isDir && toggle(key)}
              className={`flex items-center gap-1.5 text-[13px] w-full text-left rounded px-1 py-0.5 ${
                isDir ? 'text-[var(--ui-text-body)] hover:bg-[var(--ui-border-subtle-2)] hover:text-[var(--ui-text-primary)]' : 'text-[var(--ui-text-tertiary)] hover:bg-[var(--ui-border-subtle-2)]'
              }`}
            >
              <span className="w-3 flex-shrink-0">
                {isDir && (
                  <ChevronRight
                    className={`w-3 h-3 text-[var(--ui-text-tertiary)] transition-transform ${isCollapsed ? '' : 'rotate-90'}`}
                  />
                )}
              </span>
              {isDir ? (
                <Folder className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
              ) : (
                <File className="w-3.5 h-3.5 text-[var(--ui-text-quaternary)] flex-shrink-0" />
              )}
              <span className="truncate">{node.name}</span>
              {isDir && node.children && (
                <span className="text-[11px] text-[var(--ui-text-quaternary)] ml-auto">{node.children.length}</span>
              )}
            </button>
            {isDir && !isCollapsed && node.children && (
              <div style={{ paddingLeft: 16 }}>
                <TreeView nodes={node.children} depth={depth + 1} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/* ==================== 主面板 ==================== */

export default function ProjectBoardPanel() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const apiBase = getApiBase()

  const fetchProjects = () => {
    setLoading(true)
    fetch(`${apiBase}/projects`, { credentials: 'include' })
      .then((r) => r.json())
      .then((d) => setProjects(d.projects || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchProjects()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase])

  const openProject = async (name: string) => {
    setSelected(name)
    setDetail(null)
    setDetailLoading(true)
    try {
      const r = await fetch(`${apiBase}/projects/${encodeURIComponent(name)}`, { credentials: 'include' })
      const d = await r.json()
      setDetail(d)
    } catch {
      setDetail(null)
    } finally {
      setDetailLoading(false)
    }
  }

  return (
    <div className="h-full flex flex-col bg-[var(--ui-bg-muted)]">
      {/* 顶部栏 */}
      <div className="flex-shrink-0 h-12 flex items-center justify-between px-5 border-b border-[var(--ui-border-strong)] bg-white">
        <div className="flex items-center gap-2">
          <FolderKanban className="w-4 h-4 text-[var(--ui-text-strong)]" />
          <span className="text-[14px] font-medium text-[var(--ui-text-primary)]">项目看板</span>
          <span className="text-[13px] text-[var(--ui-text-tertiary)]">({projects.length})</span>
        </div>
        <button
          onClick={fetchProjects}
          disabled={loading}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ui-bg-elevated)] text-[var(--ui-text-tertiary)] transition-colors disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="flex-1 min-h-0 flex">
        {/* 左侧：项目列表 */}
        <div className="w-60 flex-shrink-0 border-r border-[var(--ui-border-strong)] bg-white overflow-y-auto">
          {loading && projects.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-4 h-4 text-[var(--ui-text-quaternary)] animate-spin" />
            </div>
          ) : projects.length === 0 ? (
            <div className="p-6 text-center text-[13px] text-[var(--ui-text-tertiary)]">暂无项目</div>
          ) : (
            <ul className="py-2">
              {projects.map((p) => (
                <li key={p.name}>
                  <button
                    onClick={() => openProject(p.name)}
                    className={`w-full text-left px-4 py-2.5 hover:bg-[var(--ui-bg-elevated)] transition-colors ${
                      selected === p.name ? 'bg-[var(--ui-bg-selected)] border-l-2 border-[var(--ui-text-strong)]' : 'border-l-2 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
                      <span className={`text-[13px] truncate ${selected === p.name ? 'text-[var(--ui-text-primary)] font-medium' : 'text-[var(--ui-text-secondary)]'}`}>{p.name}</span>
                      {p.hasPackageJson && <Package className="w-3 h-3 text-[var(--ui-text-quaternary)] flex-shrink-0" />}
                      {p.hasGit && <GitBranch className="w-3 h-3 text-[var(--ui-text-quaternary)] flex-shrink-0" />}
                    </div>
                    <p className="text-[11px] text-[var(--ui-text-tertiary)] truncate mt-0.5">{p.description || '暂无描述'}</p>
                    <p className="text-[11px] text-[var(--ui-text-quaternary)] mt-0.5">{p.fileCount} 个文件</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 右侧：项目详情 */}
        <div className="flex-1 min-w-0 overflow-y-auto p-5">
          {detailLoading ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-[var(--ui-text-quaternary)] animate-spin" />
            </div>
          ) : detail ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-[16px] font-semibold text-[var(--ui-text-primary)]">{detail.name}</h2>
                <p className="text-[13px] text-[var(--ui-text-tertiary)] mt-1">{detail.description || '暂无描述'}</p>
              </div>

              {detail.changelog && (
                <div className="rounded-xl bg-white border border-[var(--ui-border-strong)] p-4">
                  <div className="text-[13px] font-medium text-[var(--ui-text-tertiary)] mb-2">CHANGELOG</div>
                  <pre className="text-[11px] text-[var(--ui-text-body)] whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                    {detail.changelog}
                  </pre>
                </div>
              )}

              <div className="rounded-xl bg-white border border-[var(--ui-border-strong)] p-4">
                <div className="text-[13px] font-medium text-[var(--ui-text-tertiary)] mb-2">文件结构</div>
                {detail.tree && detail.tree.length > 0 ? (
                  <TreeView nodes={detail.tree} />
                ) : (
                  <div className="text-[13px] text-[var(--ui-text-quaternary)] py-2">（空）</div>
                )}
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-[var(--ui-text-quaternary)]">
              <div className="w-14 h-14 rounded-[var(--chat-radius-lg)] bg-white border border-[var(--ui-border-strong)] flex items-center justify-center mb-4">
                <FolderKanban className="w-6 h-6 text-[var(--ui-text-tertiary)]" />
              </div>
              <p className="text-[14px] text-[var(--ui-text-tertiary)]">选择左侧项目查看详情</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
