/**
 * Harness Dashboard API Server（dev 模式，G8 与生产对齐）
 *
 * 对齐生产 server.mjs 的 API 语义（批次 3 / G8）：
 * - 会话列表：读 sessions.json，isInternalSessionKey 过滤内部会话，按 updatedAt 倒序
 * - 会话引用解析 resolveSessionRef：别名(dashboard/main) / 完整 sessionKey / sessionId 反查
 * - 消息读取：transcript 解析 + extractUserText + filterAssistantContent（保留 toolCall）
 * - 系统信息 / 日志 / 项目只读接口：与生产同逻辑
 * - 发送类接口：dev 模式未连接 Gateway，返回 501（生产由 server.mjs 的 gatewayClient 实现）
 */

import type { ViteDevServer } from 'vite'
import type { IncomingMessage, ServerResponse } from 'http'
import { readFileSync, existsSync, readdirSync, statSync, mkdirSync, renameSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { execSync } from 'child_process'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ============== 路径 ==============
const SESSIONS_DIR = '/root/.openclaw/agents/main/sessions'
const SESSIONS_JSON = join(SESSIONS_DIR, 'sessions.json')
const WORKSPACE_DIR = '/root/.openclaw/workspace'
const WORKSPACES_FILE = join(__dirname, 'workspaces.json')
const WORKBENCH_ROOT = '/root/workbench'

interface Session {
  key: string
  sessionId: string
  displayName: string
  channel: string
  status: string
  model: string
  totalTokens: number
  contextTokens: number
  updatedAt: number
  type: string
}

interface MessageContent {
  type: string
  text?: string
  thinking?: string
  id?: string
  name?: string
  arguments?: Record<string, unknown>
}

interface Message {
  role: string
  content: MessageContent[] | string
  model?: string
  timestamp: number
  stopReason?: string
}

// ============== 消息解析（与生产一致） ==============

// 从用户消息内容中提取实际用户文本，去掉 Gateway 包装
function extractUserText(content: unknown): unknown {
  if (typeof content === 'string') {
    const match = content.match(/\[.+?\]\s*([\s\S]+)$/)
    return match ? match[1].trim() : content.trim()
  }
  if (Array.isArray(content)) {
    return content.map((block: MessageContent) => {
      if (block.type === 'text') {
        const text = block.text || ''
        const match = text.match(/\[.+?\]\s*([\s\S]+)$/)
        return { type: 'text', text: match ? match[1].trim() : text.trim() }
      }
      return block
    })
  }
  return content
}

// 过滤 assistant 消息内容 - 保留 text / thinking / toolCall
function filterAssistantContent(content: unknown): unknown {
  if (!Array.isArray(content)) return content
  return content.filter((block: MessageContent) => block.type === 'text' || block.type === 'thinking' || block.type === 'toolCall')
}

function readTranscript(transcriptPath: string): Message[] {
  if (!existsSync(transcriptPath)) return []

  const content = readFileSync(transcriptPath, 'utf-8')
  const lines = content.trim().split('\n')

  const messages: Message[] = []
  for (const line of lines) {
    try {
      const entry = JSON.parse(line)
      if (entry.type === 'message' && entry.message) {
        const msg = entry.message
        if (msg.role && msg.content) {
          let processedContent = msg.content

          // 用户消息：提取实际文本
          if (msg.role === 'user') {
            processedContent = extractUserText(msg.content)
          }

          // assistant 消息：过滤 toolResult
          if (msg.role === 'assistant') {
            processedContent = filterAssistantContent(msg.content)
            if (Array.isArray(processedContent) && processedContent.length === 0) continue
          }

          // 跳过 toolResult / tool 角色
          if (msg.role === 'toolResult' || msg.role === 'tool') continue

          messages.push({
            role: msg.role,
            content: processedContent as MessageContent[],
            model: msg.model || entry.modelId,
            timestamp: new Date(entry.timestamp).getTime(),
            stopReason: msg.stopReason,
          })
        }
      }
    } catch {
      // skip invalid lines
    }
  }
  return messages
}

// ============== 会话解析与列表（与生产一致） ==============

function readSessionsMap(): Record<string, any> {
  if (!existsSync(SESSIONS_JSON)) return {}
  try {
    return JSON.parse(readFileSync(SESSIONS_JSON, 'utf-8')) || {}
  } catch {
    return {}
  }
}

function isInternalSessionKey(key: string): boolean {
  if (!key) return true
  if (key.includes(':subagent:')) return true
  if (key.includes(':cron:')) return true
  if (key.includes(':heartbeat')) return true
  if (key.includes(':memory-scene-extract-')) return true
  if (key.includes(':memory-l1-extraction-')) return true
  if (key.includes(':analysis:')) return true
  return false
}

function sessionDisplayName(key: string): string {
  if (key === 'agent:main:main') return '主会话'
  if (key === 'agent:main:dashboard') return 'Dashboard 控制台'
  if (key === 'agent:main:dashboard:main') return 'Dashboard 主会话'
  if (key === 'agent:main:webchat:dashboard') return 'WebChat Dashboard'
  if (key.includes('ddingtalk:direct')) return '钉钉私聊'
  if (key.includes('ddingtalk:group')) return '钉钉群聊'
  if (key.includes('workspace:')) {
    const wsId = key.split(':').pop() || ''
    const ws = getWorkspaces().find((w) => w.sessionKey === key)
    return ws ? `工作空间 · ${ws.name}` : `工作空间 ${wsId.slice(0, 8)}`
  }
  const parts = key.split(':')
  const last = parts[parts.length - 1] || key
  return last.length > 20 ? last.slice(0, 20) + '…' : last
}

function resolveSessionRef(ref: string): { sessionKey: string; sessionId: string | null } | null {
  if (!ref) return null
  const sessionsData = readSessionsMap()

  // 1. 别名
  let resolvedRef = ref
  if (resolvedRef === 'dashboard') resolvedRef = 'agent:main:dashboard'
  else if (resolvedRef === 'main') resolvedRef = 'agent:main:main'

  // 2. 直接是 sessionKey
  if (resolvedRef.startsWith('agent:')) {
    const info = sessionsData[resolvedRef]
    return { sessionKey: resolvedRef, sessionId: info?.sessionId || null }
  }

  // 3. sessionId（UUID）反查
  for (const [key, info] of Object.entries(sessionsData)) {
    if (info.sessionId === resolvedRef) {
      return { sessionKey: key, sessionId: info.sessionId }
    }
  }

  return null
}

function getSessions(): Session[] {
  const sessionsData = readSessionsMap()
  const sessions: Session[] = []

  for (const [key, sessionInfo] of Object.entries(sessionsData)) {
    if (isInternalSessionKey(key)) continue

    sessions.push({
      key,
      sessionId: sessionInfo.sessionId || key,
      displayName: sessionDisplayName(key),
      channel: sessionInfo.lastChannel || 'internal',
      status: sessionInfo.status || 'done',
      model: sessionInfo.model || 'glm-5',
      totalTokens: sessionInfo.totalTokens || 0,
      contextTokens: sessionInfo.contextTokens || 200000,
      updatedAt: sessionInfo.updatedAt || sessionInfo.startedAt || Date.now(),
      type: 'main',
    })
  }

  sessions.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
  return sessions
}

// ============== Workspace（自包含读取，与生产 workspaceStore 同一 JSON） ==============

interface Workspace {
  id: string
  name: string
  sessionKey: string
  createdAt: number
  updatedAt: number
}

function getWorkspaces(): Workspace[] {
  if (!existsSync(WORKSPACES_FILE)) return []
  try {
    return JSON.parse(readFileSync(WORKSPACES_FILE, 'utf-8')) || []
  } catch {
    return []
  }
}

function getWorkspaceById(id: string): Workspace | null {
  return getWorkspaces().find((w) => w.id === id) || null
}

// ============== 系统信息 / 日志（与生产一致） ==============

function getSystemInfo(): Record<string, string> {
  const uptimeRaw = readFileSync('/proc/uptime', 'utf-8').trim().split(/\s+/)[0]
  const uptimeSec = Math.floor(parseFloat(uptimeRaw) || 0)
  const d = Math.floor(uptimeSec / 86400)
  const h = Math.floor((uptimeSec % 86400) / 3600)
  const m = Math.floor((uptimeSec % 3600) / 60)

  const memRaw = readFileSync('/proc/meminfo', 'utf-8')
  const memTotal = parseInt(memRaw.match(/MemTotal:\s+(\d+)/)?.[1] || '0', 10)
  const memAvailable = parseInt(memRaw.match(/MemAvailable:\s+(\d+)/)?.[1] || '0', 10)
  const memUsedKb = Math.max(memTotal - memAvailable, 0)
  const memPercent = memTotal > 0 ? Math.round((memUsedKb / memTotal) * 100) : 0

  const loadRaw = readFileSync('/proc/loadavg', 'utf-8').trim().split(/\s+/)

  return {
    uptime: `${d}天 ${h}时 ${m}分`,
    memory: `${(memUsedKb / 1048576).toFixed(1)}G / ${(memTotal / 1048576).toFixed(1)}G (${memPercent}%)`,
    cpu: `1m:${loadRaw[0]} 5m:${loadRaw[1]} 15m:${loadRaw[2]}`,
    gateway: 'unknown', // dev 模式无 gateway 客户端
  }
}

function getSystemLogs(lines: number): string[] {
  const result = execSync(
    'export XDG_RUNTIME_DIR=/run/user/0; journalctl --user -u openclaw-gateway -n ' + lines + ' --no-pager -o short-iso',
    { cwd: '/tmp', encoding: 'utf-8', timeout: 5000, stdio: ['pipe', 'pipe', 'pipe'] }
  )
  return result
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      const m = l.match(/^\S+T\S+\s+\S+\s+\S+\[\d+\]:\s?(.*)$/)
      return m ? m[1] : l
    })
    .slice(-lines)
}

// ============== 项目只读（与生产一致） ==============

interface TreeNode {
  name: string
  type: string
  children?: TreeNode[]
}

function scanDirectory(dirPath: string, maxDepth = 5, currentDepth = 0): TreeNode[] {
  if (!existsSync(dirPath) || currentDepth >= maxDepth) return []

  const items = readdirSync(dirPath)
  const result: TreeNode[] = []

  for (const item of items) {
    if (item.startsWith('.') || item === 'node_modules' || item === 'dist' || item === '__pycache__') continue

    const fullPath = join(dirPath, item)
    try {
      const stats = statSync(fullPath)
      if (stats.isDirectory()) {
        result.push({
          name: item,
          type: 'folder',
          children: scanDirectory(fullPath, maxDepth, currentDepth + 1),
        })
      } else {
        result.push({ name: item, type: 'file' })
      }
    } catch {
      // 忽略无法访问的文件
    }
  }

  result.sort((a, b) => {
    if (a.type === b.type) return a.name.localeCompare(b.name)
    return a.type === 'folder' ? -1 : 1
  })

  return result
}

function countFiles(tree: TreeNode[]): number {
  let count = 0
  for (const item of tree) {
    if (item.type === 'file') count++
    else if (item.children) count += countFiles(item.children)
  }
  return count
}

function getProjectDescription(projectPath: string): string {
  const readmePath = join(projectPath, 'README.md')
  if (!existsSync(readmePath)) return '暂无简介'
  try {
    const content = readFileSync(readmePath, 'utf-8')
    const lines = content.split('\n')
    let description = ''
    let foundTitle = false
    for (const line of lines) {
      if (line.startsWith('# ') || line.startsWith('## ')) {
        foundTitle = true
        continue
      }
      if (foundTitle && line.trim() && !line.startsWith('#') && !line.startsWith('>') && !line.startsWith('-') && !line.startsWith('*')) {
        description = line.trim()
        break
      }
    }
    if (!description) {
      for (const line of lines) {
        if (line.trim() && !line.startsWith('#') && !line.startsWith('>') && !line.startsWith('---')) {
          description = line.trim()
          break
        }
      }
    }
    return description.slice(0, 100) || '暂无简介'
  } catch {
    return '暂无简介'
  }
}

// ============== API 路由 ==============

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk: Buffer) => (body += chunk))
    req.on('end', () => resolve(body))
  })
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}

// ========== Workbench 辅助函数（D3 2026-09-04）==========
function getWorkbenchExperts() {
  const expertsDir = join(WORKBENCH_ROOT, 'experts')
  if (!existsSync(expertsDir)) return []
  return readdirSync(expertsDir)
    .filter((f) => {
      try { return statSync(join(expertsDir, f)).isDirectory() } catch { return false }
    })
    .map((dir) => {
      const pluginPath = join(expertsDir, dir, 'plugin.json')
      if (!existsSync(pluginPath)) return { name: dir, hasPlugin: false }
      try {
        const p = JSON.parse(readFileSync(pluginPath, 'utf-8'))
        return {
          name: p.name || dir,
          version: p.version,
          expertType: p.expertType,
          entryAgent: p.entryAgent,
          displayName: p.displayName?.zh || p.name || dir,
          description: p.description,
          members: (p.members || []).map((m: any) => ({ id: m.id, displayName: m.displayName?.zh || m.id, role: m.role })),
          orchestration: p.orchestration || null,
          hasPlugin: true,
        }
      } catch {
        return { name: dir, hasPlugin: false }
      }
    })
}

function getWorkbenchSpaces() {
  const spacesDir = join(WORKBENCH_ROOT, 'spaces')
  if (!existsSync(spacesDir)) return []
  return readdirSync(spacesDir)
    .filter((f) => {
      try { return statSync(join(spacesDir, f)).isDirectory() } catch { return false }
    })
    .map((name) => {
      const tasksDir = join(spacesDir, name, 'tasks')
      let taskCount = 0
      let lastTask: { name: string; files: string[] } | null = null
      try {
        if (existsSync(tasksDir)) {
          const tasks = readdirSync(tasksDir).filter((t) => {
            try { return statSync(join(tasksDir, t)).isDirectory() } catch { return false }
          })
          taskCount = tasks.length
          if (taskCount > 0) {
            const latest = tasks.slice().sort().reverse()[0]
            const files = readdirSync(join(tasksDir, latest)).filter((f) => !f.startsWith('.'))
            lastTask = { name: latest, files }
          }
        }
      } catch {}
      return { name, taskCount, lastTask }
    })
}

async function handleAPI(req: IncomingMessage, res: ServerResponse) {
  const url = req.url || ''
  const method = req.method || 'GET'

  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

  if (method === 'OPTIONS') {
    res.writeHead(200)
    res.end()
    return
  }

  try {
    // ---------- 系统信息 ----------
    if (url === '/api/system/info' && method === 'GET') {
      sendJson(res, 200, getSystemInfo())
      return
    }

    // ---------- 系统日志 ----------
    if (url.startsWith('/api/system/logs') && method === 'GET') {
      const parsed = new URL(url, 'http://localhost')
      const lines = Math.min(Math.max(parseInt(parsed.searchParams.get('lines') || '20', 10) || 20, 1), 200)
      sendJson(res, 200, { logs: getSystemLogs(lines) })
      return
    }

    // ---------- 会话列表（G5 对齐：过滤内部会话 + 倒序） ----------
    if (url === '/api/sessions' && method === 'GET') {
      const sessions = getSessions()
      sendJson(res, 200, { count: sessions.length, sessions })
      return
    }

    // ---------- 会话消息（G5 对齐：resolveSessionRef 三种引用） ----------
    const messagesMatch = url.match(/^\/api\/sessions\/([^\/]+)\/messages$/)
    if (messagesMatch && method === 'GET') {
      const ref = decodeURIComponent(messagesMatch[1])
      const resolved = resolveSessionRef(ref)

      if (!resolved) {
        sendJson(res, 404, { error: '会话不存在', ref })
        return
      }

      const { sessionKey, sessionId } = resolved

      if (!sessionId) {
        sendJson(res, 200, { sessionKey, sessionId: null, messages: [], truncated: false, authoritative: false, reason: 'session-uninitialized', error: '会话未初始化' })
        return
      }

      const transcriptPath = join(SESSIONS_DIR, `${sessionId}.jsonl`)
      if (!existsSync(transcriptPath)) {
        sendJson(res, 200, { sessionKey, sessionId, messages: [], truncated: false, authoritative: false, reason: 'transcript-missing', error: '会话文件不存在' })
        return
      }

      const messages = readTranscript(transcriptPath)
      sendJson(res, 200, {
        sessionKey,
        sessionId,
        messages: messages.slice(-100),
        truncated: messages.length > 100,
      })
      return
    }

    // ---------- 发送消息（dev 无 Gateway，返回 501；生产由 server.mjs 实现） ----------
    const sendMatch = url.match(/^\/api\/sessions\/([^\/]+)\/send$/)
    if (sendMatch && method === 'POST') {
      const ref = decodeURIComponent(sendMatch[1])
      const resolved = resolveSessionRef(ref)

      if (!resolved) {
        sendJson(res, 404, { error: '会话不存在', ref })
        return
      }

      await readBody(req) // 消费 body，保持请求完整
      sendJson(res, 501, {
        error: '开发模式未连接 Gateway，消息发送仅生产环境可用（server.mjs）',
        sessionKey: resolved.sessionKey,
      })
      return
    }

    // ---------- 工作空间列表 ----------
    if (url === '/api/workspaces' && method === 'GET') {
      const workspaces = getWorkspaces()
      sendJson(res, 200, { count: workspaces.length, workspaces })
      return
    }

    // ---------- 工作空间消息 ----------
    const wsMessagesMatch = url.match(/^\/api\/workspaces\/([^\/]+)\/messages$/)
    if (wsMessagesMatch && method === 'GET') {
      const wsId = wsMessagesMatch[1]
      const workspace = getWorkspaceById(wsId)

      if (!workspace) {
        sendJson(res, 404, { error: '工作空间不存在' })
        return
      }

      const sessionsData = readSessionsMap()
      const wsSession = sessionsData[workspace.sessionKey]
      const sessionId = wsSession?.sessionId || null

      let allMessages: Message[] = []
      if (sessionId) {
        const transcriptPath = join(SESSIONS_DIR, `${sessionId}.jsonl`)
        if (existsSync(transcriptPath)) {
          allMessages = readTranscript(transcriptPath)
        }
      }

      sendJson(res, 200, {
        workspace,
        sessionId,
        messages: allMessages.slice(-100),
        truncated: allMessages.length > 100,
      })
      return
    }

    // ---------- 工作空间发送（dev 无 Gateway） ----------
    const wsSendMatch = url.match(/^\/api\/workspaces\/([^\/]+)\/send$/)
    if (wsSendMatch && method === 'POST') {
      await readBody(req)
      sendJson(res, 501, { error: '开发模式未连接 Gateway，发送功能仅生产可用（server.mjs）' })
      return
    }

    // ---------- 项目列表（只读） ----------
    if (url === '/api/projects' && method === 'GET') {
      const items = readdirSync(WORKSPACE_DIR)
      const projects: any[] = []

      for (const item of items) {
        if (item.startsWith('.') || item === 'claude-code-analysis') continue

        const projectPath = join(WORKSPACE_DIR, item)
        try {
          const stats = statSync(projectPath)
          if (!stats.isDirectory()) continue

          const hasPackageJson = existsSync(join(projectPath, 'package.json'))
          const hasReadme = existsSync(join(projectPath, 'README.md'))
          const hasGit = existsSync(join(projectPath, '.git'))
          if (!hasPackageJson && !hasReadme && !hasGit) continue

          const tree = scanDirectory(projectPath, 2)
          projects.push({
            name: item,
            description: getProjectDescription(projectPath),
            fileCount: countFiles(tree),
            hasPackageJson,
            hasGit,
            path: projectPath,
            isSpecial: false,
          })
        } catch {
          // 忽略无法访问的目录
        }
      }

      projects.sort((a, b) => {
        if (a.hasPackageJson !== b.hasPackageJson) return a.hasPackageJson ? -1 : 1
        return a.name.localeCompare(b.name)
      })

      sendJson(res, 200, { count: projects.length, projects })
      return
    }

    // ---------- 项目详情（只读） ----------
    const projectDetailMatch = url.match(/^\/api\/projects\/([^\/]+)$/)
    if (projectDetailMatch && method === 'GET') {
      const projectName = projectDetailMatch[1]
      const projectPath = join(WORKSPACE_DIR, projectName)

      if (!existsSync(projectPath)) {
        sendJson(res, 404, { error: '项目不存在' })
        return
      }

      const tree = scanDirectory(projectPath, 5)
      const changelogPath = join(projectPath, 'CHANGELOG.md')
      const hasChangelog = existsSync(changelogPath)

      sendJson(res, 200, {
        name: projectName,
        description: getProjectDescription(projectPath),
        tree,
        path: projectPath,
        hasChangelog,
        changelog: hasChangelog ? readFileSync(changelogPath, 'utf-8').slice(0, 5000) : null,
      })
      return
    }

    // ========== Workbench API（D3 2026-09-04）==========
    // 读真实 workbench/experts/ 专家包清单
    if (url === '/api/workbench/experts' && method === 'GET') {
      const experts = getWorkbenchExperts()
      sendJson(res, 200, { count: experts.length, experts })
      return
    }
    // 列 workbench/spaces/
    if (url === '/api/workbench/spaces' && method === 'GET') {
      const spaces = getWorkbenchSpaces()
      sendJson(res, 200, { count: spaces.length, spaces })
      return
    }
    // 创建空间（建目录 + 初始化 README/tasks/shared）
    if (url === '/api/workbench/spaces' && method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}')
      const name = (body.name || '').trim()
      if (!name || /[\/\\]/.test(name)) { sendJson(res, 400, { error: '无效空间名（禁止路径字符）' }); return }
      const dir = join(WORKBENCH_ROOT, 'spaces', name)
      if (existsSync(dir)) { sendJson(res, 409, { error: '空间已存在' }); return }
      mkdirSync(join(dir, 'tasks'), { recursive: true })
      mkdirSync(join(dir, 'shared'), { recursive: true })
      writeFileSync(join(dir, 'README.md'), `# 工作空间：${name}\n\n> 由 dashboard 工作台创建（D3）\n`, 'utf-8')
      sendJson(res, 201, { ok: true, name })
      return
    }
    // 空间详情（tasks 列表）
    const wsTasksMatch = url.match(/^\/api\/workbench\/spaces\/([^/]+)\/tasks$/)
    if (wsTasksMatch && method === 'GET') {
      const name = wsTasksMatch[1]
      const tasksDir = join(WORKBENCH_ROOT, 'spaces', name, 'tasks')
      if (!existsSync(tasksDir)) { sendJson(res, 404, { error: '空间不存在' }); return }
      const tasks = readdirSync(tasksDir).filter((t) => {
        try { return statSync(join(tasksDir, t)).isDirectory() } catch { return false }
      }).map((t) => {
        const files: Record<string, number> = {}
        try { readdirSync(join(tasksDir, t)).forEach((f) => { if (!f.startsWith('.')) files[f] = statSync(join(tasksDir, t, f)).size }) } catch {}
        return { name: t, files }
      }).sort((a, b) => b.name.localeCompare(a.name))
      sendJson(res, 200, { space: name, tasks })
      return
    }
    // 删除空间 → 异步归档到 archive/
    const wsDelMatch = url.match(/^\/api\/workbench\/spaces\/([^/]+)$/)
    if (wsDelMatch && method === 'DELETE') {
      const name = wsDelMatch[1]
      const dir = join(WORKBENCH_ROOT, 'spaces', name)
      if (!existsSync(dir)) { sendJson(res, 404, { error: '空间不存在' }); return }
      const archiveDir = join(WORKBENCH_ROOT, 'archive')
      mkdirSync(archiveDir, { recursive: true })
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const dest = join(archiveDir, `${name}-${ts}`)
      renameSync(dir, dest)
      sendJson(res, 200, { ok: true, archivedTo: dest })
      return
    }

    // ---------- 404 ----------
    sendJson(res, 404, { error: 'Not found' })
  } catch (error: any) {
    console.error('API error:', error?.message || error)
    sendJson(res, 500, { error: 'Internal server error' })
  }
}

// Vite 插件
export function apiPlugin() {
  return {
    name: 'harness-api',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(handleAPI)
    },
  }
}
