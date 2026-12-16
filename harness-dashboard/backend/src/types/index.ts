export interface ApiResponse<T = unknown> {
  success: boolean
  data?: T
  error?: string
  message?: string
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
}

export interface HealthCheckResponse {
  status: 'healthy' | 'degraded' | 'unhealthy'
  timestamp: string
  version: string
  uptime: number
  services: {
    database: 'connected' | 'disconnected'
    redis: 'connected' | 'disconnected'
    gateway: 'connected' | 'disconnected' | 'unknown'
    websocket: 'connected' | 'disconnected'
  }
}
