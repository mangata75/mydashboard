import { marked } from 'marked'
import type { Task, TaskStatus, TaskPriority } from '../types/harness'

/** 解析 TASKS.md 文件 */
export async function parseTasksMarkdown(content: string): Promise<Task[]> {
  const tasks: Task[] = []
  const lines = content.split('\n')
  
  let currentWave = 0
  let inTable = false
  let tableHeaders: string[] = []
  
  for (const line of lines) {
    // 检测 Wave 标题
    const waveMatch = line.match(/##\s+Wave\s+(\d+)/)
    if (waveMatch) {
      currentWave = parseInt(waveMatch[1], 10)
      continue
    }
    
    // 检测表格开始
    if (line.trim().startsWith('|')) {
      if (!inTable) {
        // 解析表头
        tableHeaders = line
          .split('|')
          .map((h) => h.trim())
          .filter(Boolean)
        inTable = true
        continue
      }
      
      // 跳过分隔行
      if (line.includes('---')) continue
      
      // 解析表格行
      const cells = line
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean)
      
      if (cells.length >= 4) {
        const task = parseTaskRow(cells, tableHeaders, currentWave)
        if (task) tasks.push(task)
      }
    } else {
      inTable = false
    }
  }
  
  return tasks
}

/** 解析表格行为任务对象 */
function parseTaskRow(
  cells: string[],
  headers: string[],
  wave: number
): Task | null {
  try {
    // 根据 ID 列定位
    const idIndex = headers.findIndex((h) => h.toLowerCase().includes('id'))
    const titleIndex = headers.findIndex((h) => h.toLowerCase().includes('任务') || h.toLowerCase().includes('title'))
    const statusIndex = headers.findIndex((h) => h.toLowerCase().includes('状态') || h.toLowerCase().includes('status'))
    const priorityIndex = headers.findIndex((h) => h.toLowerCase().includes('优先级') || h.toLowerCase().includes('priority'))
    const estimateIndex = headers.findIndex((h) => h.toLowerCase().includes('工时') || h.toLowerCase().includes('estimate'))
    const depsIndex = headers.findIndex((h) => h.toLowerCase().includes('依赖') || h.toLowerCase().includes('dep'))
    
    const id = cells[idIndex >= 0 ? idIndex : 0]
    const title = cells[titleIndex >= 0 ? titleIndex : 1]
    
    // 解析状态
    const statusText = cells[statusIndex >= 0 ? statusIndex : 2]?.toLowerCase() || 'pending'
    const status: TaskStatus = 
      statusText.includes('完成') || statusText.includes('completed') ? 'completed' :
      statusText.includes('进行') || statusText.includes('progress') ? 'in_progress' :
      statusText.includes('阻塞') || statusText.includes('blocked') ? 'blocked' : 'pending'
    
    // 解析优先级
    const priorityText = cells[priorityIndex >= 0 ? priorityIndex : 3]?.toUpperCase() || 'P1'
    const priority: TaskPriority = 
      priorityText.includes('P0') ? 'P0' :
      priorityText.includes('P2') ? 'P2' : 'P1'
    
    // 解析工时
    const estimateText = cells[estimateIndex >= 0 ? estimateIndex : 4] || ''
    const estimate = parseFloat(estimateText.replace(/[^0-9.]/g, '')) || undefined
    
    // 解析依赖
    const depsText = cells[depsIndex >= 0 ? depsIndex : 5] || ''
    const dependencies = depsText
      .split(/[,\s]+/)
      .filter((d) => d.startsWith('T-'))
    
    return {
      id,
      title,
      wave,
      status,
      priority,
      estimate,
      dependencies,
    }
  } catch {
    return null
  }
}

/** 解析 HARNESS-STATE.md 状态文件 */
export function parseHarnessState(content: string): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  const lines = content.split('\n')
  
  let currentSection = ''
  let currentObj: Record<string, unknown> = result
  
  for (const line of lines) {
    // 检测 YAML 格式的键值对
    const match = line.match(/^-\s+(\w+):\s*"?([^"]*)"?$/)
    if (match) {
      const [, key, value] = match
      if (value === 'true') currentObj[key] = true
      else if (value === 'false') currentObj[key] = false
      else if (/^\d+$/.test(value)) currentObj[key] = parseInt(value, 10)
      else currentObj[key] = value
    }
    
    // 检测 section
    const sectionMatch = line.match(/^###\s+(\w+)$/)
    if (sectionMatch) {
      currentSection = sectionMatch[1]
      result[currentSection] = {}
      currentObj = result[currentSection] as Record<string, unknown>
    }
  }
  
  return result
}

/** 将 Markdown 转换为 HTML */
export async function markdownToHtml(content: string): Promise<string> {
  return await marked(content)
}
