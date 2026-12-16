import { motion, AnimatePresence } from 'framer-motion'
import { Bot, User, ChevronDown, ChevronRight } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import type { Message, MessageContent } from '@/types/chat'

interface Props {
  messages: Message[]
}

export function MessageHistory({ messages }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const shouldAutoScroll = useRef(true)

  // 自动滚动到最新消息
  useEffect(() => {
    if (shouldAutoScroll.current && containerRef.current) {
      const container = containerRef.current
      container.scrollTop = container.scrollHeight
    }
  }, [messages])

  // 用户手动滚动时，取消自动滚动
  const handleScroll = () => {
    if (containerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = containerRef.current
      // 如果接近底部（100px 内），恢复自动滚动
      shouldAutoScroll.current = scrollHeight - scrollTop - clientHeight < 100
    }
  }

  // 滚动到底部
  const scrollToBottom = () => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
      shouldAutoScroll.current = true
    }
  }

  return (
    <div 
      ref={containerRef}
      onScroll={handleScroll}
      className="h-full overflow-y-auto p-4 space-y-3 scrollbar-visible relative"
    >
      {/* 消息列表 */}
      <AnimatePresence initial={false}>
        {messages.map((msg, idx) => (
          <MessageItem key={msg.timestamp || idx} message={msg} />
        ))}
      </AnimatePresence>

      {/* 空状态 */}
      {messages.length === 0 && (
        <div className="text-center text-gray-500 py-20">
          <p className="text-sm">暂无消息</p>
          <p className="text-xs mt-2 text-gray-600">选择其他会话查看历史记录</p>
        </div>
      )}

      {/* 滚动到底部按钮（不自动滚动时显示） */}
      {!shouldAutoScroll.current && messages.length > 0 && (
        <motion.button
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          onClick={scrollToBottom}
          className="fixed bottom-28 right-8 w-10 h-10 rounded-full bg-pink-500/80 hover:bg-pink-500 flex items-center justify-center shadow-lg transition-colors z-20"
        >
          <ChevronDown className="w-5 h-5 text-white" />
        </motion.button>
      )}

      <div className="h-4" />
    </div>
  )
}

function MessageItem({ message }: { message: Message }) {
  const isAssistant = message.role === 'assistant'
  const isUser = message.role === 'user'

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex gap-2 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
    >
      {/* 头像 */}
      <div
        className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${
          isAssistant
            ? 'bg-gradient-to-br from-pink-500 to-purple-500'
            : 'bg-gradient-to-br from-cyan-500 to-blue-500'
        }`}
      >
        {isAssistant ? (
          <Bot className="w-3.5 h-3.5 text-white" />
        ) : (
          <User className="w-3.5 h-3.5 text-white" />
        )}
      </div>

      {/* 消息内容 - 最大宽度 600px */}
      <div className="max-w-[600px] min-w-[200px]">
        {/* 模型标签 */}
        {isAssistant && message.model && (
          <div className="text-xs text-pink-400/50 mb-1 ml-1">🤖 {message.model}</div>
        )}

        {/* 内容块 */}
        <div className={`rounded-xl p-3 ${
          isUser
            ? 'bg-gradient-to-r from-cyan-500/20 to-blue-500/20 border border-cyan-500/20'
            : 'bg-white/5 border border-white/10'
        }`}>
          {message.content.map((content, idx) => (
            <ContentBlock key={idx} content={content} />
          ))}
        </div>

        {/* 时间戳 */}
        {message.timestamp && (
          <div className={`text-xs text-gray-500 mt-1 ${isUser ? 'text-right mr-1' : 'ml-1'}`}>
            {new Date(message.timestamp).toLocaleTimeString('zh-CN', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </div>
        )}
      </div>
    </motion.div>
  )
}

function ContentBlock({ content }: { content: MessageContent }) {
  const [expanded, setExpanded] = useState(false)

  switch (content.type) {
    case 'text': {
      const text = content.text || ''
      const isLong = text.length > 200
      
      return (
        <div className="text-sm text-white/90 leading-relaxed">
          <p className="whitespace-pre-wrap">
            {isLong && !expanded ? text.slice(0, 200) + '...' : text}
          </p>
          {isLong && (
            <button
              onClick={() => setExpanded(!expanded)}
              className="mt-2 text-xs text-pink-400/70 hover:text-pink-400 transition-colors"
            >
              {expanded ? '收起' : `展开全部 (${text.length} 字)`}
            </button>
          )}
        </div>
      )
    }

    case 'thinking':
      return (
        <div className="mt-2 first:mt-0">
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-1 text-xs text-yellow-400/70 hover:text-yellow-400 transition-colors w-full text-left"
          >
            {expanded ? (
              <ChevronDown className="w-3 h-3 flex-shrink-0" />
            ) : (
              <ChevronRight className="w-3 h-3 flex-shrink-0" />
            )}
            <span>💭 思考过程</span>
            <span className="text-gray-500 ml-auto text-[10px]">{expanded ? '点击收起' : '点击展开'}</span>
          </button>
          {expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="mt-2 p-2 rounded-lg bg-yellow-500/10 border border-yellow-500/20 overflow-hidden"
            >
              <div className="text-xs text-yellow-200/80 whitespace-pre-wrap max-h-60 overflow-y-auto scrollbar-visible">
                {content.thinking}
              </div>
            </motion.div>
          )}
        </div>
      )

    case 'toolCall':
      return (
        <div className="mt-2 first:mt-0">
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-1 text-xs text-cyan-400/70 hover:text-cyan-400 transition-colors w-full text-left"
          >
            {expanded ? (
              <ChevronDown className="w-3 h-3 flex-shrink-0" />
            ) : (
              <ChevronRight className="w-3 h-3 flex-shrink-0" />
            )}
            <span>🔧 {content.name}</span>
            <span className="text-gray-500 ml-auto text-[10px]">{expanded ? '点击收起' : '点击展开'}</span>
          </button>
          {expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="mt-2 p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/20 overflow-hidden"
            >
              <pre className="text-xs text-cyan-200/80 whitespace-pre-wrap max-h-60 overflow-y-auto scrollbar-visible">
                {JSON.stringify(content.arguments, null, 2)}
              </pre>
            </motion.div>
          )}
        </div>
      )

    default:
      return null
  }
}