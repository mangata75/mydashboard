/**
 * Workspace 存储 - JSON 文件持久化
 * 
 * 工作空间数据结构:
 * {
 *   id: string,           // 唯一标识
 *   name: string,         // 工作空间名称
 *   sessionKey: string,   // 对应的 Gateway 会话标识
 *   createdAt: number,    // 创建时间
 *   updatedAt: number,    // 更新时间
 * }
 */

import { readFileSync, writeFileSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA_FILE = join(__dirname, 'workspaces.json')

function loadWorkspaces() {
  if (!existsSync(DATA_FILE)) return []
  try {
    return JSON.parse(readFileSync(DATA_FILE, 'utf-8'))
  } catch {
    return []
  }
}

function saveWorkspaces(workspaces) {
  writeFileSync(DATA_FILE, JSON.stringify(workspaces, null, 2), 'utf-8')
}

export function getAllWorkspaces() {
  return loadWorkspaces()
}

export function getWorkspaceById(id) {
  return loadWorkspaces().find(w => w.id === id)
}

export function createWorkspace(name) {
  const workspaces = loadWorkspaces()
  const id = `ws_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const now = Date.now()
  const workspace = {
    id,
    name: name.trim(),
    sessionKey: `agent:main:workspace:${id}`,
    createdAt: now,
    updatedAt: now,
  }
  workspaces.push(workspace)
  saveWorkspaces(workspaces)
  return workspace
}

export function renameWorkspace(id, newName) {
  const workspaces = loadWorkspaces()
  const ws = workspaces.find(w => w.id === id)
  if (!ws) return null
  ws.name = newName.trim()
  ws.updatedAt = Date.now()
  saveWorkspaces(workspaces)
  return ws
}

export function deleteWorkspace(id) {
  const workspaces = loadWorkspaces()
  const filtered = workspaces.filter(w => w.id !== id)
  if (filtered.length === workspaces.length) return false
  saveWorkspaces(filtered)
  return true
}
