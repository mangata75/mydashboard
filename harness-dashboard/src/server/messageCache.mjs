/**
 * MessageCache - 内存消息缓存
 * 
 * 用于存储实时消息，避免数据库依赖
 * 每个会话最多缓存 100 条消息
 */

export const MAX_MESSAGES_PER_SESSION = 100

export function createMessageCache() {
  const sessions = new Map()

  return {
    /**
     * 添加消息到缓存
     * @param {string} sessionKey - 会话标识
     * @param {object} message - 消息对象
     * @returns {boolean} - 是否添加成功（去重检查）
     */
    addMessage(sessionKey, message) {
      if (!sessionKey || !message || !message.id) {
        console.warn('[MessageCache] Invalid message or sessionKey')
        return false
      }

      const messages = sessions.get(sessionKey) || []
      
      // 去重检查
      if (messages.find(m => m.id === message.id)) {
        console.log('[MessageCache] Duplicate message:', message.id)
        return false
      }

      messages.push({
        ...message,
        cachedAt: Date.now()
      })

      sessions.set(sessionKey, messages)
      
      // 自动清理
      this.prune(sessionKey)
      
      console.log('[MessageCache] Added message to session:', sessionKey.slice(0, 20), '...', 'total:', messages.length)
      return true
    },

    /**
     * 获取会话的所有消息
     * @param {string} sessionKey - 会话标识
     * @returns {array} - 消息数组
     */
    getMessages(sessionKey) {
      return sessions.get(sessionKey) || []
    },

    /**
     * 清理旧消息（保留最近 MAX_MESSAGES_PER_SESSION 条）
     * @param {string} sessionKey - 会话标识
     */
    prune(sessionKey) {
      const messages = sessions.get(sessionKey)
      if (!messages) return

      if (messages.length > MAX_MESSAGES_PER_SESSION) {
        const pruned = messages.slice(-MAX_MESSAGES_PER_SESSION)
        sessions.set(sessionKey, pruned)
        console.log('[MessageCache] Pruned session:', sessionKey.slice(0, 20), '...', 'from', messages.length, 'to', pruned.length)
      }
    },

    /**
     * 清理会话缓存
     * @param {string} sessionKey - 会话标识
     */
    clearSession(sessionKey) {
      sessions.delete(sessionKey)
      console.log('[MessageCache] Cleared session:', sessionKey.slice(0, 20), '...')
    },

    /**
     * 清理所有过期会话（超过 24 小时）
     */
    clearExpiredSessions() {
      const now = Date.now()
      const maxAge = 24 * 60 * 60 * 1000 // 24 小时

      for (const [sessionKey, messages] of sessions) {
        if (messages.length > 0) {
          const lastMessage = messages[messages.length - 1]
          if (lastMessage.cachedAt && now - lastMessage.cachedAt > maxAge) {
            sessions.delete(sessionKey)
            console.log('[MessageCache] Expired session cleared:', sessionKey.slice(0, 20), '...')
          }
        }
      }
    },

    /**
     * 获取缓存统计信息
     */
    getStats() {
      let totalMessages = 0
      for (const messages of sessions.values()) {
        totalMessages += messages.length
      }
      return {
        sessionCount: sessions.size,
        totalMessages,
        maxMessagesPerSession: MAX_MESSAGES_PER_SESSION
      }
    },

    /**
     * 获取所有会话列表
     */
    getSessionKeys() {
      return Array.from(sessions.keys())
    }
  }
}

export default createMessageCache