/**
 * GatewayEventHandler - 处理 Gateway 的 chat 事件
 * 
 * 接收 Gateway 的 chat 事件，转发到 WebSocket 客户端
 */

export function createGatewayEventHandler(cache, wss) {
  return {
    /**
     * 处理 chat 事件
     * @param {object} event - Gateway chat 事件
     *   - sessionKey: 会话标识
     *   - message: 消息内容
     *   - messageId: 消息 ID（可选）
     */
    handleChatEvent(event) {
      if (!event) {
        console.warn('[GatewayEventHandler] Empty event received')
        return
      }

      console.log('[GatewayEventHandler] Chat event: runId:', event.runId, 'seq:', event.seq, 'state:', event.state, 'stopReason:', event.message?.stopReason, 'role:', event.message?.role)

      // 提取 sessionKey
      const sessionKey = event.sessionKey || event.session
      if (!sessionKey) {
        console.warn('[GatewayEventHandler] No sessionKey in event')
        return
      }

      // 构建消息对象
      // 注意：id 必须稳定——优先真实 messageId，否则用 runId 派生（同一 run 的流式增量共享 id）
      // 避免旧版 chat 事件无 messageId 时每次生成随机 id 导致前端重复追加
      const stableId = event.messageId || (event.runId ? `run_${event.runId}` : null)
      const message = {
        id: stableId || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        role: event.role || 'assistant',
        content: event.content || event.message?.content || event.message || [],
        timestamp: event.timestamp || Date.now(),
        status: 'sent',
        sessionKey,
        runId: event.runId || undefined,
        stopReason: event.stopReason || event.message?.stopReason || undefined,
      }

      // 处理不同的 content 格式
      if (typeof message.content === 'string') {
        message.content = [{ type: 'text', text: message.content }]
      } else if (Array.isArray(message.content) && message.content.length > 0) {
        // 保持原格式
      } else if (event.message && typeof event.message === 'object') {
        message.content = event.message.content || []
        message.role = event.message.role || 'assistant'
      }

      // 存储到缓存
      if (cache) {
        cache.addMessage(sessionKey, message)
      }

      // 推送到 WebSocket 客户端（带 type: 'chat'，前端据此处理实时更新）
      if (wss) {
        wss.broadcastToSession(sessionKey, {
          type: 'chat',
          ...message,
        })
      }

      console.log('[GatewayEventHandler] Chat event processed for session:', sessionKey.slice(0, 30), '...')
    },

    /**
     * 处理 agent 状态更新事件
     */
    handleStatusEvent(event) {
      const sessionKey = event.sessionKey || event.session
      if (!sessionKey) return

      console.log('[GatewayEventHandler] Status event:', event.status, 'for', sessionKey.slice(0, 30), '...')

      if (wss) {
        wss.broadcastToSession(sessionKey, {
          type: 'status',
          sessionKey,
          data: {
            agentStatus: event.status,
            timestamp: Date.now()
          }
        })
      }
    }
  }
}

export default createGatewayEventHandler