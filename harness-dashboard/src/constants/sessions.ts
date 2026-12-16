/**
 * Dashboard 会话常量
 * 
 * Dashboard 专用会话配置，用于固定会话连接
 * sessionId 从 API 动态获取，不再硬编码
 */

export const DASHBOARD_SESSION = {
  /** Gateway sessionKey */
  key: 'agent:main:dashboard:main',
  /** 本地 sessionId（从 API 动态获取） */
  sessionId: '',
  /** 显示名称 */
  displayName: 'Dashboard 控制台',
  /** 渠道 */
  channel: 'webchat',
  /** 用户 ID */
  userId: '',
} as const

export type DashboardSession = typeof DASHBOARD_SESSION