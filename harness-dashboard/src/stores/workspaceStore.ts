/**
 * workspaceStore - 工作空间状态管理
 */

import { create } from 'zustand'
import { notifyDshSpacesChanged } from '@/lib/dshBridge'

export interface Workspace {
  id: string
  name: string
  sessionKey: string
  createdAt: number
  updatedAt: number
}

interface WorkspaceStore {
  workspaces: Workspace[]
  selectedWorkspaceId: string | null
  loading: boolean
  error: string | null
  
  fetchWorkspaces: () => Promise<void>
  createWorkspace: (name: string) => Promise<Workspace | null>
  renameWorkspace: (id: string, name: string) => Promise<boolean>
  deleteWorkspace: (id: string) => Promise<boolean>
  selectWorkspace: (id: string | null) => void
}

function getToken(): string | null {
  // 优先从 URL 路径获取 token（与 chatStore 一致）
  const match = window.location.pathname.match(/^\/([a-f0-9]{64})/)
  if (match) return match[1]
  // 降级从 cookie 获取
  const cookies = document.cookie.split(';').map(c => c.trim())
  const sessionToken = cookies.find(c => c.startsWith('session='))?.split('=')[1]
  return sessionToken || null
}

function getApiBase(): string {
  const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
  if (match) return match[1] + '/api/workspaces'
  // 反代子路径部署（/wb/* → dashboard）时，API 也挂在 /wb 下；否则 /api 会被父页(dsh)吃掉
  if (window.location.pathname.startsWith('/wb')) return '/wb/api/workspaces'
  return '/api/workspaces'
}

/** 空间列表变更后通知父页（dsh 侧栏的空间列表），父页据此重拉，不做轮询 */
function notifyParentWorkspacesChanged() {
  notifyDshSpacesChanged()
}

async function apiCall(path: string, options: RequestInit = {}) {
  const token = getToken()
  const base = getApiBase()
  const url = token
    ? `${base}${path}?token=${token}`
    : `${base}${path}`

  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })
  
  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: 'Request failed' }))
    throw new Error(data.error || `HTTP ${res.status}`)
  }
  
  return res.json()
}

export const useWorkspaceStore = create<WorkspaceStore>((set) => ({
  workspaces: [],
  selectedWorkspaceId: null,
  loading: false,
  error: null,
  
  fetchWorkspaces: async () => {
    set({ loading: true, error: null })
    try {
      const data = await apiCall('')
      set({ workspaces: data.workspaces || [], loading: false })
    } catch (e) {
      set({ error: (e as Error).message, loading: false })
    }
  },
  
  createWorkspace: async (name: string) => {
    try {
      const data = await apiCall('', {
        method: 'POST',
        body: JSON.stringify({ name }),
      })
      if (data.workspace) {
        set(state => ({
          workspaces: [...state.workspaces, data.workspace],
        }))
        notifyParentWorkspacesChanged()
        return data.workspace
      }
      return null
    } catch (e) {
      set({ error: (e as Error).message })
      return null
    }
  },
  
  renameWorkspace: async (id: string, name: string) => {
    try {
      const data = await apiCall(`/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name }),
      })
      if (data.workspace) {
        set(state => ({
          workspaces: state.workspaces.map(w =>
            w.id === id ? data.workspace : w
          ),
        }))
        notifyParentWorkspacesChanged()
        return true
      }
      return false
    } catch (e) {
      set({ error: (e as Error).message })
      return false
    }
  },
  
  deleteWorkspace: async (id: string) => {
    try {
      await apiCall(`/${id}`, { method: 'DELETE' })
      set(state => ({
        workspaces: state.workspaces.filter(w => w.id !== id),
        selectedWorkspaceId: state.selectedWorkspaceId === id ? null : state.selectedWorkspaceId,
      }))
      notifyParentWorkspacesChanged()
      return true
    } catch (e) {
      set({ error: (e as Error).message })
      return false
    }
  },
  
  selectWorkspace: (id: string | null) => {
    set({ selectedWorkspaceId: id })
  },
}))
