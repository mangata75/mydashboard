import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowLeft, MessageCircle, RefreshCw, Loader2 } from 'lucide-react'
import { useChat } from '@/hooks/useChat'
import { MessageHistory, MessageInput } from '@/components/chat'

export default function ChatPage() {
  const {
    messages,
    sending,
    loading,
    sendMessage,
    refreshCurrentSession,
  } = useChat()

  // 刷新消息历史
  const handleRefresh = async () => {
    await refreshCurrentSession()
  }

  return (
    <div className="fixed inset-0 bg-gradient-to-br from-[#0a0a1a] via-[#1a1a2e] to-[#0f0f23] overflow-hidden">
      {/* 背景装饰 */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-1/2 -right-1/2 w-full h-full bg-gradient-radial from-pink-500/10 via-transparent to-transparent" />
        <div className="absolute -bottom-1/2 -left-1/2 w-full h-full bg-gradient-radial from-cyan-500/10 via-transparent to-transparent" />
      </div>

      <div className="relative z-10 h-full flex flex-col">
        {/* 顶部栏 */}
        <div className="flex-shrink-0 h-14 flex items-center justify-between px-4 border-b border-white/10 bg-[#0a0a1a]/80 backdrop-blur-sm">
          <Link to="/">
            <motion.button
              whileHover={{ x: -5 }}
              className="flex items-center gap-2 text-white/70 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              返回首页
            </motion.button>
          </Link>

          <div className="flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-pink-400" />
            <h1 className="text-lg font-bold text-white">Dashboard 控制台</h1>
          </div>

          {/* 刷新按钮 */}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={handleRefresh}
            disabled={loading}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-pink-500/20 hover:bg-pink-500/30 border border-pink-500/30 text-pink-400 transition-colors disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span className="text-sm">刷新</span>
          </motion.button>
        </div>

        {/* 消息区域 - 全屏 */}
        <div className="flex-1 flex flex-col min-h-0 bg-[#0f0f23]/50">
          {/* 消息历史 */}
          <div className="flex-1 min-h-0 overflow-hidden">
            <MessageHistory messages={messages} />
          </div>

          {/* 输入框 */}
          <div className="flex-shrink-0 border-t border-white/10 bg-[#0a0a1a]/80 backdrop-blur-sm">
            <MessageInput
              onSend={sendMessage}
              disabled={false}
              sending={sending}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
