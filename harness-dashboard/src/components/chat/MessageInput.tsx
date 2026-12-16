import { motion } from 'framer-motion'
import { Send, Loader2 } from 'lucide-react'
import { useState, useRef } from 'react'

interface Props {
  onSend: (message: string) => void
  disabled: boolean
  sending: boolean
}

export function MessageInput({ onSend, disabled, sending }: Props) {
  const [input, setInput] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const handleSend = () => {
    if (!input.trim() || disabled || sending) return
    
    onSend(input.trim())
    setInput('')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
    // Shift+Enter 默认行为是换行
  }

  return (
    <div className="p-4 border-t border-white/10">
      <div className="flex gap-3 items-end">
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入消息... (Shift+Enter 换行，Enter 发送)"
          disabled={disabled}
          rows={2}
          className="flex-1 bg-white/10 border border-white/20 rounded-2xl px-4 py-3 text-white placeholder-gray-400 focus:outline-none focus:border-pink-400/50 focus:ring-2 focus:ring-pink-400/20 transition-all disabled:opacity-50 resize-none"
        />
        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={handleSend}
          disabled={disabled || sending || !input.trim()}
          className="h-auto px-5 py-3 rounded-2xl bg-gradient-to-r from-pink-500 to-purple-500 text-white flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {sending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
        </motion.button>
      </div>
    </div>
  )
}