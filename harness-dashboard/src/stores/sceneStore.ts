/**
 * sceneStore — 场景切换状态管理
 *
 * 需求4: 侧边栏场景 = 新建任务、项目、专家技能、资料库、空间
 */

import { create } from 'zustand'

export type SceneId = 'welcome' | 'new-task' | 'chat' | 'dev' | 'monitor' | 'experts' | 'library' | 'spaces' | 'workbench' | 'workflow' | 'plugins'

export interface Scene {
  id: SceneId
  label: string
  icon: string
  description: string
}

export const SCENES: Scene[] = [
  { id: 'welcome',  label: '首页',   icon: 'Home', description: '工作台首页' },
  { id: 'new-task', label: '新建任务', icon: 'Plus', description: '创建新任务' },
  { id: 'chat',     label: '对话',   icon: 'MessageCircle', description: '完整对话工作区' },
  { id: 'dev',      label: '项目',   icon: 'FolderKanban',  description: '项目看板' },
  { id: 'experts',  label: '专家技能', icon: 'Sparkles', description: '专家与技能管理' },
  { id: 'library',  label: '资料库', icon: 'Library', description: '资料库与文件管理' },
  { id: 'spaces',   label: '空间',   icon: 'Layers', description: '工作空间列表' },
  { id: 'monitor',  label: '监控',   icon: 'LayoutDashboard', description: '系统状态监控' },
  { id: 'workbench', label: '工作台', icon: 'Layers', description: '专家团工作台（空间/专家/编排）' },
  { id: 'workflow',  label: '工作流', icon: 'Workflow', description: '工作流执行（DSL runner 五阶段管线）' },
  { id: 'plugins',   label: '插件',   icon: 'Puzzle', description: '插件管理（开关 / 卸载）' },
]

export interface TaskPrefill {
  tab: string
  domain?: string
  scene?: string
}

interface SceneStore {
  currentScene: SceneId
  taskPrefill: TaskPrefill | null
  setScene: (scene: SceneId) => void
  setTaskPrefill: (prefill: TaskPrefill | null) => void
}

export const useSceneStore = create<SceneStore>((set) => ({
  currentScene: 'new-task',
  taskPrefill: null,
  setScene: (scene) => set({ currentScene: scene }),
  setTaskPrefill: (prefill) => set({ taskPrefill: prefill }),
}))
