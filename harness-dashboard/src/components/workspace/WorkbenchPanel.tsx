/**
 * WorkbenchPanel — 工作台面板（D3 2026-09-04）
 * 把真实 workbench 接到 dashboard UI：空间管理 + 专家清单 + 空间内专家配置 + 任务查看
 */

import { useEffect, useState } from 'react'
import { Layers, Sparkles, Users, Plus, ChevronRight, FolderKanban, Archive, MessageSquare } from 'lucide-react'
import { useChatStore } from '@/stores/chatStore'
import { useSceneStore } from '@/stores/sceneStore'
import { notifyDshSpacesChanged } from '@/lib/dshBridge'

interface ExpertInfo {
  name: string
  version?: string
  expertType?: string
  entryAgent?: string
  displayName?: string
  description?: string
  members?: { id: string; displayName: string; role: string }[]
  hasPlugin?: boolean
}

interface SpaceInfo {
  name: string
  taskCount: number
  lastTask: { name: string; files: string[] } | null
}

interface TaskInfo {
  name: string
  files: Record<string, number>
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  // 反代子路径部署（/wb/* → dashboard）时，API 也在 /wb 下；否则 /api 会被父页(dsh)吃掉返回 404
  const m = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
  const base = m ? m[1] + '/api' : (window.location.pathname.startsWith('/wb') ? '/wb/api' : '/api')
  const target = url.startsWith('/api/') ? base + url.slice(4) : url
  const res = await fetch(target, options)
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`)
  return res.json() as Promise<T>
}

export default function WorkbenchPanel() {
  const [experts, setExperts] = useState<ExpertInfo[]>([])
  const [spaces, setSpaces] = useState<SpaceInfo[]>([])
  const [tasks, setTasks] = useState<TaskInfo[]>([])
  const [activeSpace, setActiveSpace] = useState<string | null>(null)
  const [spaceTeam, setSpaceTeam] = useState<string[]>([])
  const [showCreate, setShowCreate] = useState(false)
  const [newSpaceName, setNewSpaceName] = useState('')
  const [err, setErr] = useState('')
  const [expandedTask, setExpandedTask] = useState<string | null>(null)
  const [taskFileContent, setTaskFileContent] = useState<string>('')
  const switchToSession = useChatStore((s) => s.switchToSession)
  const setScene = useSceneStore((s) => s.setScene)

  const load = async () => {
    try {
      const [e, s] = await Promise.all([
        api<{ experts: ExpertInfo[] }>('/api/workbench/experts'),
        api<{ spaces: SpaceInfo[] }>('/api/workbench/spaces'),
      ])
      setExperts(e.experts)
      setSpaces(s.spaces)
    } catch (e: any) { setErr(e.message) }
  }

  useEffect(() => { load() }, [])

  const handleCreate = async () => {
    const name = newSpaceName.trim()
    if (!name) return
    try {
      await api('/api/workbench/spaces', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })
      notifyDshSpacesChanged()
      setNewSpaceName('')
      setShowCreate(false)
      load()
    } catch (e: any) { setErr(e.message) }
  }

  const handleDelete = async (name: string) => {
    if (!window.confirm(`确认归档空间「${name}」？将移入 archive/（可回溯）`)) return
    try {
      await api(`/api/workbench/spaces/${name}`, { method: 'DELETE' })
      notifyDshSpacesChanged()
      if (activeSpace === name) { setActiveSpace(null); setTasks([]) }
      load()
    } catch (e: any) { setErr(e.message) }
  }

  const handleOpenSpace = async (name: string) => {
    setActiveSpace(name)
    setErr('')
    try {
      const [t, teamFile] = await Promise.all([
        api<{ tasks: TaskInfo[] }>(`/api/workbench/spaces/${name}/tasks`).catch(() => ({ tasks: [] as TaskInfo[] })),
        api<{ members: string[] }>(`/api/workbench/space-team?space=${name}`).catch(() => null),
      ])
      setTasks(t.tasks)
      setSpaceTeam(teamFile?.members || [])
    } catch (e: any) { setErr(e.message) }
  }

  // 空间内对话入口：绑定 agent:main:workbench:<space> 会话 → 切到 chat（main 可在空间上下文编排）
  const handleEnterSpaceChat = (spaceName: string) => {
    switchToSession(`agent:main:workbench:${spaceName}`, `空间·${spaceName}`)
    setScene('chat')
  }

  // 展开任务 → 读产出文件内容
  const handleExpandTask = async (taskName: string) => {
    if (expandedTask === taskName) { setExpandedTask(null); setTaskFileContent(''); return }
    setExpandedTask(taskName)
    setTaskFileContent('')
    try {
      // 读第一个 md 文件（需求/交付/产出）
      const t = tasks.find((x) => x.name === taskName)
      const mdFiles = t ? Object.keys(t.files).filter((f) => f.endsWith('.md')) : []
      if (mdFiles.length > 0 && activeSpace) {
        const file = await api<{ content: string }>(`/api/workbench/spaces/${activeSpace}/file?path=tasks/${taskName}/${mdFiles[mdFiles.length - 1]}`).catch(() => null)
        if (file) setTaskFileContent(file.content.slice(0, 2000))
      }
    } catch {}
  }

  const toggleExpert = async (expertName: string) => {
    if (!activeSpace) return
    const next = spaceTeam.includes(expertName) ? spaceTeam.filter((x) => x !== expertName) : [...spaceTeam, expertName]
    setSpaceTeam(next)
    try {
      await api(`/api/workbench/space-team?space=${activeSpace}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ members: next }) })
    } catch (e: any) { setErr(e.message) }
  }

  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="max-w-3xl mx-auto px-8 py-10">
        <div className="flex items-center gap-2 mb-1">
          <Layers className="w-5 h-5 text-indigo-600" />
          <h1 className="text-[16px] font-semibold tracking-tight text-[var(--ui-text-primary)]">工作台</h1>
          <span className="text-[11px] text-[var(--ui-text-quaternary)] bg-[var(--ui-bg-elevated)] rounded-full px-1.5 py-px">Workbench</span>
        </div>
        <p className="text-[13px] text-[var(--ui-text-quaternary)] mb-6">专家团协作：工作空间管理 · 专家配置入团 · 空间内对话/任务</p>

        {err && <div className="mb-4 p-2 rounded bg-red-50 text-red-600 text-[13px]">{err}</div>}

        {/* ===== 工作空间 ===== */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <FolderKanban className="w-3.5 h-3.5 text-[var(--ui-text-tertiary)]" />
              <span className="text-[13px] font-medium text-[var(--ui-text-tertiary)] tracking-wide">工作空间（{spaces.length}）</span>
            </div>
            <button onClick={() => setShowCreate(true)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--ui-border)] text-[11px] text-[var(--ui-text-body)] hover:border-indigo-300 hover:text-indigo-600 transition-colors">
              <Plus className="w-3 h-3" />新建空间
            </button>
          </div>

          {spaces.length === 0 && <p className="text-[13px] text-[var(--ui-text-quaternary)] py-4">暂无工作空间，点击"新建空间"创建</p>}

          {spaces.map((s) => (
            <div key={s.name} className="mb-2 border border-[var(--ui-border)] rounded-lg overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 hover:bg-[var(--ui-bg-subtle)] cursor-pointer"
                onClick={() => handleOpenSpace(s.name)}>
                <div className="flex items-center gap-2">
                  <ChevronRight className={`w-3.5 h-3.5 text-[var(--ui-text-quaternary)] transition-transform ${activeSpace === s.name ? 'rotate-90' : ''}`} />
                  <span className="text-[14px] text-[var(--ui-text-primary)]">{s.name}</span>
                  <span className="text-[11px] text-[var(--ui-text-quaternary)] bg-[var(--ui-bg-elevated)] rounded-full px-1.5 py-px">{s.taskCount} 任务</span>
                </div>
                <button onClick={(e) => { e.stopPropagation(); handleDelete(s.name) }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-[var(--ui-text-quaternary)] hover:text-red-500 hover:bg-red-50">
                  <Archive className="w-3 h-3" />归档
                </button>
              </div>

              {activeSpace === s.name && (
                <div className="px-3 pb-3 bg-[var(--ui-bg-subtle)]">
                  {/* 空间内对话入口 */}
                  <div className="mt-2 mb-2">
                    <button onClick={() => handleEnterSpaceChat(s.name)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] hover:bg-indigo-700 transition-colors">
                      <MessageSquare className="w-3 h-3" />进入空间对话
                    </button>
                    <p className="text-[11px] text-[var(--ui-text-quaternary)] mt-1">在该空间上下文与主 AI 对话（可编排专家团）</p>
                  </div>
                  {/* 专家配置入团 */}
                  <div className="mt-2 mb-3">
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <Users className="w-3 h-3 text-indigo-500" />
                      <span className="text-[11px] font-medium text-[var(--ui-text-body)]">专家配置（{spaceTeam.length} 入团）</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {experts.map((ex) => (
                        <button key={ex.name} onClick={() => toggleExpert(ex.name)}
                          className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                            spaceTeam.includes(ex.name)
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-[var(--ui-text-tertiary)] border-[var(--ui-border-mid)] hover:border-indigo-300'
                          }`}>
                          {ex.displayName || ex.name}
                          {ex.expertType === 'team' ? '（团）' : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* 任务列表 */}
                  <div className="text-[11px] text-[var(--ui-text-tertiary)]">
                    <div className="font-medium mb-1">任务（{tasks.length}）</div>
                    {tasks.length === 0 && <p className="text-[var(--ui-text-quaternary)]">暂无任务</p>}
                    {tasks.map((t) => (
                      <div key={t.name}>
                        <div className="flex items-center gap-2 py-1 cursor-pointer hover:bg-white rounded px-1"
                          onClick={() => handleExpandTask(t.name)}>
                          <ChevronRight className={`w-3 h-3 text-[var(--ui-text-quaternary)] transition-transform ${expandedTask === t.name ? 'rotate-90' : ''}`} />
                          <span className="text-[var(--ui-text-primary)]">{t.name}</span>
                          <span className="text-[11px] text-[var(--ui-text-quaternary)]">{Object.keys(t.files).filter((f) => f.includes('.md')).join(' · ')}</span>
                        </div>
                        {expandedTask === t.name && taskFileContent && (
                          <pre className="mt-1 p-2 bg-white border border-[var(--ui-border)] rounded text-[11px] text-[var(--ui-text-body)] whitespace-pre-wrap max-h-48 overflow-y-auto">{taskFileContent}</pre>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* ===== 专家清单 ===== */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-3.5 h-3.5 text-[var(--ui-text-tertiary)]" />
            <span className="text-[13px] font-medium text-[var(--ui-text-tertiary)] tracking-wide">专家包（{experts.length}）</span>
          </div>
          {experts.map((ex) => (
            <div key={ex.name} className="mb-2 p-3 border border-[var(--ui-border)] rounded-lg">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-medium text-[var(--ui-text-primary)]">{ex.displayName || ex.name}</span>
                  <span className="text-[11px] text-[var(--ui-text-quaternary)] bg-[var(--ui-bg-elevated)] rounded-full px-1.5 py-px">
                    {ex.expertType === 'team' ? `团队·${ex.members?.length || 0}人` : '单专家'}
                  </span>
                </div>
                <span className="text-[11px] text-[var(--ui-text-quaternary)]">{ex.entryAgent}</span>
              </div>
              {ex.description && <p className="text-[13px] text-[var(--ui-text-tertiary)] mt-1">{ex.description}</p>}
              {ex.expertType === 'team' && ex.members && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {ex.members.map((m) => (
                    <span key={m.id} className="px-1.5 py-px rounded bg-[var(--ui-bg-elevated)] text-[11px] text-[var(--ui-text-tertiary)]">
                      {m.displayName}{m.role === 'lead' ? '·队长' : ''}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 新建空间弹窗 */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50"
          onClick={() => setShowCreate(false)}>
          <div className="bg-white rounded-xl p-5 w-80" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-[14px] font-semibold text-[var(--ui-text-primary)] mb-3">新建工作空间</h3>
            <input autoFocus value={newSpaceName} onChange={(e) => setNewSpaceName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
              placeholder="空间名称"
              className="w-full px-3 py-2 mb-3 border border-[var(--ui-border-mid)] rounded-lg text-[14px] outline-none focus:border-indigo-400" />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowCreate(false)} className="px-3 py-1.5 rounded-lg text-[13px] text-[var(--ui-text-tertiary)] hover:bg-[var(--ui-bg-elevated)]">取消</button>
              <button onClick={handleCreate} className="px-3 py-1.5 rounded-lg text-[13px] bg-indigo-600 text-white hover:bg-indigo-700">创建</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
