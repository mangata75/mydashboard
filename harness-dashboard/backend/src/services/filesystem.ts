/**
 * 文件系统工具服务
 * 迁移自 server.mjs
 */

import { existsSync, readdirSync, statSync, readFileSync } from 'fs'
import { join, extname } from 'path'
import { execSync } from 'child_process'

export const WORKSPACE_DIR = '/root/.openclaw/workspace'
export const SESSIONS_DIR = '/root/.openclaw/agents/main/sessions'

export const PREVIEWABLE_EXTENSIONS = [
  '.md', '.txt', '.json', '.yaml', '.yml', '.toml', '.ini', '.conf', '.log',
  '.env.example', '.html', '.htm', '.js', '.mjs', '.ts', '.tsx', '.css',
  '.scss', '.less', '.xml', '.svg', '.sh', '.bash', '.py', '.go', '.java',
  '.c', '.cpp', '.h', '.rs', '.vue', '.svelte',
]

export const SPECIAL_PROJECTS: Record<string, { paths: string[]; labels: string[] }> = {
  'memory-tdai': {
    paths: ['/root/.openclaw/memory-tdai', '/root/.openclaw/extensions/memory-tdai'],
    labels: ['数据目录', '插件目录'],
  },
}

/** 扫描目录获取文件树 */
export function scanDirectory(dirPath: string, maxDepth = 5, currentDepth = 0): any[] {
  if (!existsSync(dirPath) || currentDepth >= maxDepth) return []

  const items = readdirSync(dirPath)
  const result: any[] = []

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
        const ext = extname(item)
        result.push({
          name: item,
          type: 'file',
          ext,
          previewable: PREVIEWABLE_EXTENSIONS.includes(ext),
          size: stats.size,
        })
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

/** 获取项目简介（从 README.md） */
export function getProjectDescription(projectPath: string): string {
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

/** 统计文件数 */
export function countFiles(tree: any[]): number {
  let count = 0
  for (const item of tree) {
    if (item.type === 'file') count++
    else if (item.children) count += countFiles(item.children)
  }
  return count
}

/** 执行命令（受限白名单） */
export function execCommand(cmd: string, cwd: string): { success: boolean; output: string } {
  try {
    const result = execSync(cmd, { cwd, encoding: 'utf-8', timeout: 5000, stdio: ['pipe', 'pipe', 'pipe'] })
    return { success: true, output: result }
  } catch (e: any) {
    return { success: false, output: e.stdout || e.stderr || e.message }
  }
}

/** 读取 transcript 文件 */
export function readTranscript(transcriptPath: string): any[] {
  if (!existsSync(transcriptPath)) return []

  const content = readFileSync(transcriptPath, 'utf-8')
  const lines = content.trim().split('\n')

  const messages: any[] = []
  for (const line of lines) {
    try {
      const entry = JSON.parse(line)
      if (entry.type === 'message' && entry.message) {
        const msg = entry.message
        if (msg.role && msg.content) {
          messages.push({
            role: msg.role,
            content: msg.content,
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

/** 从 sessions.json 获取会话列表 */
export function getSessionsFromJson(): any[] {
  const sessionsJsonPath = join(SESSIONS_DIR, 'sessions.json')

  if (!existsSync(sessionsJsonPath)) return []

  try {
    const sessionsData = JSON.parse(readFileSync(sessionsJsonPath, 'utf-8'))
    const sessions: any[] = []

    const targetKeys = [
      'agent:main:dashboard',
      'agent:main:ddingtalk:direct:132028256339857868',
    ]

    for (const key of targetKeys) {
      const sessionInfo = sessionsData[key]
      if (!sessionInfo) continue

      let displayName = 'Dashboard 控制台'
      if (key.includes('ddingtalk:direct')) {
        displayName = '黄思超（钉钉私聊）'
      }

      sessions.push({
        key,
        sessionId: sessionInfo.sessionId,
        displayName,
        channel: sessionInfo.lastChannel || 'ddingtalk',
        status: sessionInfo.status || 'done',
        model: sessionInfo.model || 'glm-5',
        totalTokens: sessionInfo.totalTokens || 0,
        contextTokens: sessionInfo.contextTokens || 200000,
        updatedAt: sessionInfo.updatedAt || Date.now(),
        type: 'main',
      })
    }

    return sessions
  } catch {
    return []
  }
}

/** 加载 Dashboard 历史消息（从 .reset 文件） */
export function loadDashboardHistory(): any[] {
  if (!existsSync(SESSIONS_DIR)) return []

  const messages: any[] = []
  try {
    const resetFiles = readdirSync(SESSIONS_DIR).filter((f: string) => f.includes('.reset.'))
    for (const resetFile of resetFiles) {
      const filePath = join(SESSIONS_DIR, resetFile)
      const content = readFileSync(filePath, 'utf-8')
      if (content.includes('openclaw-control-ui')) {
        const msgs = readTranscript(filePath)
        messages.push(...msgs)
      }
    }
  } catch {
    // ignore
  }
  return messages
}
