import { format, formatDistanceToNow } from 'date-fns'
import { zhCN } from 'date-fns/locale/zh-CN'

/** 格式化日期 */
export function formatDate(date: Date | string | undefined): string {
  if (!date) return '-'
  const d = typeof date === 'string' ? new Date(date) : date
  return format(d, 'yyyy-MM-dd HH:mm', { locale: zhCN })
}

/** 格式化相对时间 */
export function formatRelativeTime(date: Date | string | undefined): string {
  if (!date) return '-'
  const d = typeof date === 'string' ? new Date(date) : date
  return formatDistanceToNow(d, { addSuffix: true, locale: zhCN })
}

/** 格式化工时 */
export function formatEstimate(hours: number | undefined): string {
  if (!hours) return '-'
  if (hours < 1) return `${Math.round(hours * 60)}分钟`
  if (hours < 24) return `${hours}小时`
  const days = Math.floor(hours / 8)
  const remainHours = hours % 8
  return remainHours > 0 ? `${days}天${remainHours}小时` : `${days}天`
}

/** 格式化进度百分比 */
export function formatProgress(current: number, total: number): string {
  if (total === 0) return '0%'
  return `${Math.round((current / total) * 100)}%`
}
