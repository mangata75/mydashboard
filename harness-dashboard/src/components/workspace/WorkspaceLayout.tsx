/**
 * WorkspaceLayout — 桌面型工作区主布局（dsh 极简风格）
 *
 * 设计规范（对照 DeepSeek Harness）：
 * - 背景极浅：base white / panel var(--ui-bg-subtle) / elevated var(--ui-bg-elevated) / hover var(--ui-bg-hover)
 * - 边框极淡 var(--ui-border)/var(--ui-border-strong)，文字主 var(--ui-text-primary) / 次 var(--ui-text-tertiary) / 弱 var(--ui-text-quaternary)
 * - 字号克制：顶部栏/侧边栏以 11-12px 为主，正文 12-13px
 * - 品牌强调靛蓝 indigo-600（var(--ui-accent)），避免紫/青混色
 *
 * 需求4: 场景支持 新建任务、项目、专家技能、资料库、空间
 */

import { useSceneStore } from '@/stores/sceneStore'
import { useChatStore } from '@/stores/chatStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { Sparkles, Minus, Square, X, Menu } from 'lucide-react'
import { useState, useEffect } from 'react'
import WorkbuddySidebar from './WorkbuddySidebar'
import WelcomeScreen from './WelcomeScreen'
import ChatPanel from './ChatPanel'
import TaskCreatePanel from './TaskCreatePanel'
import ProjectBoardPanel from './ProjectBoardPanel'
import MonitorPanel from './MonitorPanel'
import StatusBar from './StatusBar'
import ExpertsPanel from './ExpertsPanel'
import WorkbenchPanel from './WorkbenchPanel'
import LibraryPanel from './LibraryPanel'
import SpacesPanel from './SpacesPanel'
import WorkflowPanel from './WorkflowPanel'
import PluginsPanel from './PluginsPanel'
import PetHost from './PetHost'

function SceneContent() {
  const scene = useSceneStore((s) => s.currentScene)

  switch (scene) {
    case 'new-task':
      return <TaskCreatePanel />
    case 'chat':
      return <ChatPanel />
    case 'dev':
      return <ProjectBoardPanel />
    case 'monitor':
      return <MonitorPanel />
    case 'experts':
      return <ExpertsPanel />
    case 'library':
      return <LibraryPanel />
    case 'spaces':
      return <SpacesPanel />
    case 'workbench':
      return <WorkbenchPanel />
    case 'workflow':
      return <WorkflowPanel />
    case 'plugins':
      return <PluginsPanel />
    case 'welcome':
    default:
      return <WelcomeScreen />
  }
}

function TitleBar() {
  return (
    <div className="h-10 flex-shrink-0 flex items-center justify-between px-4 bg-white border-b border-[var(--ui-border)] select-none">
      <div className="flex items-center gap-2">
        <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
        <span className="text-[13px] font-semibold text-[var(--ui-text-primary)] tracking-tight">OpenClaw</span>
        <span className="text-[11px] text-[var(--ui-text-quaternary)] font-medium tracking-wide">HARNESS</span>
      </div>
      <div className="flex items-center gap-2 text-[var(--ui-text-quaternary)]">
        <button className="w-6 h-6 flex items-center justify-center hover:bg-[var(--ui-bg-hover)] rounded-md transition-colors">
          <Minus className="w-3 h-3" />
        </button>
        <button className="w-6 h-6 flex items-center justify-center hover:bg-[var(--ui-bg-hover)] rounded-md transition-colors">
          <Square className="w-3 h-3" />
        </button>
        <button className="w-6 h-6 flex items-center justify-center hover:bg-red-50 hover:text-red-500 rounded-md transition-colors">
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  )
}

export default function WorkspaceLayout() {
  // 嵌入模式：作为 dsh 的子页时（?embed=1）隐藏 dashboard 自带外壳，只留内容区，
  // 侧栏接管交给外层 dsh，避免出现两条侧栏。
  const params = new URLSearchParams(window.location.search)
  const EMBED = params.get('embed') === '1'
  const sceneParam = params.get('scene')
  useEffect(() => {
    if (sceneParam) useSceneStore.getState().setScene(sceneParam as never)
  }, [sceneParam])

  // ?session=<sessionKey>：直接打开指定会话（父页「宠物」用它固定到自己那条会话）
  const sessionParam = params.get('session')
  useEffect(() => {
    if (!sessionParam) return
    useChatStore.getState().switchToSession(sessionParam, sessionParam === 'agent:main:pet' ? '宠物' : undefined)
    useSceneStore.getState().setScene('chat')
  }, [sessionParam])

  // 点空间后折叠 dashboard 自带侧栏：父页 dsh 已有一条侧栏，两条并列会挤压内容
  // 触发节点：dsh 侧栏空间行点击 → postMessage({type:'dsh:select-workspace', collapse:true})
  const [hideSide, setHideSide] = useState(false)
  // 2026-10-29：父页（dsh）侧栏的空间列表点进来时，切到该空间会话。
  // 触发节点：dsh 侧栏 sidebar.workspaces 里的空间行 onClick → postMessage('dsh:select-workspace')
  useEffect(() => {
    const onDshMessage = (e: MessageEvent) => {
      const data = e.data
      if (!data) return
      // 点父页「工作区」= 要完整 dashboard，把子页侧栏放回来
      if (data.type === 'dsh:show-sidebar') {
        setHideSide(false)
        return
      }
      if (data.type !== 'dsh:select-workspace') return
      const name = typeof data.name === 'string' ? data.name : ''
      const id = typeof data.id === 'string' ? data.id : ''
      if (!name && !id) return
      if (data.collapse) setHideSide(true)
      if (name) {
        useChatStore.getState().switchToSession(`agent:main:workbench:${name}`, `空间·${name}`)
      }
      if (id) useWorkspaceStore.getState().selectWorkspace(id)
      useSceneStore.getState().setScene('chat')
    }
    window.addEventListener('message', onDshMessage)
    return () => window.removeEventListener('message', onDshMessage)
  }, [])

  // 移动端侧栏抽屉：< md 时侧栏浮层显示，避免挤压主内容（2026-10-28 平铺改造）
  const [sideOpen, setSideOpen] = useState(false)
  // 桌宠开关：从后端读，PetPanel 保存时通过事件同步
  const [petEnabled, setPetEnabled] = useState(false)
  useEffect(() => {
    let alive = true
    fetch('/wb/api/plugins').then(r => r.json()).then(j => { const p = (j.plugins||[]).find((x: { id: string }) => x.id === 'dsh-pet'); if (alive) setPetEnabled(!!p?.enabled) }).catch(() => {})
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (typeof detail?.enabled === 'boolean') setPetEnabled(detail.enabled)
    }
    window.addEventListener('pet-config-changed', onChanged)
    return () => { alive = false; window.removeEventListener('pet-config-changed', onChanged) }
  }, [])

  return (
    <div className="fixed inset-0 flex flex-col bg-white">
      {!EMBED && <TitleBar />}
      <div className="flex-1 min-h-0 flex relative">
        {!EMBED && sideOpen && (
          <div
            className="md:hidden fixed inset-0 top-10 bottom-8 bg-black/25 z-30"
            onClick={() => setSideOpen(false)}
          />
        )}
        {!EMBED && !hideSide && (
          <div
            onClick={() => setSideOpen(false)}
            className={`${
              sideOpen ? 'translate-x-0' : '-translate-x-full'
            } md:translate-x-0 fixed md:static left-0 top-10 bottom-8 md:top-auto md:bottom-auto z-40 transition-transform duration-200 md:transition-none`}
          >
            <WorkbuddySidebar />
          </div>
        )}

        {!EMBED && (
          <button
            onClick={() => setSideOpen(true)}
            aria-label="打开导航"
            className="md:hidden absolute left-2 top-2 z-20 w-7 h-7 flex items-center justify-center rounded-md border border-[var(--ui-border)] bg-white text-[var(--ui-text-tertiary)]"
          >
            <Menu className="w-3.5 h-3.5" />
          </button>
        )}

        <div className={EMBED ? "flex-1 min-w-0 bg-white" : "flex-1 min-w-0 bg-white pl-10 md:pl-0"}>
          <SceneContent />
        </div>
      </div>
      {!EMBED && <StatusBar />}
      <PetHost enabled={petEnabled} />
    </div>
  )
}
