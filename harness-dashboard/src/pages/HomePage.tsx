import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ChevronRight, BarChart3, Folder, MessageCircle, Stars } from 'lucide-react'

// ============== 动画配置 ==============

const fadeInUp = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.5, ease: 'easeOut' },
}

const staggerContainer = {
  animate: {
    transition: {
      staggerChildren: 0.1,
    },
  },
}

// ============== 功能卡片数据 ==============

const features = [
  {
    icon: BarChart3,
    title: '流程可视化',
    description: '实时监控AI Agent开发流程，四阶段Gate检查一目了然',
    gradient: 'from-pink-500 to-rose-500',
  },
  {
    icon: Folder,
    title: '项目全景',
    description: '多项目目录结构展示，任务进度追踪，状态文件解析',
    gradient: 'from-cyan-500 to-blue-500',
  },
  {
    icon: MessageCircle,
    title: '智能对话',
    description: '与Harness AI助手交互，自然语言查询项目状态',
    gradient: 'from-purple-500 to-violet-500',
  },
]

export default function HomePage() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-[#0a0a1a] via-[#1a1a2e] to-[#0f0f23]">
      {/* 内容层 */}
      <div className="relative z-10 min-h-screen flex items-center justify-center px-4 py-8">
        <motion.div
          initial="initial"
          animate="animate"
          variants={staggerContainer}
          className="w-full max-w-[800px]"
        >
          {/* 毛玻璃主容器 */}
          <motion.div
            variants={fadeInUp}
            className="backdrop-blur-[12px] bg-black/40 rounded-[32px] p-8 md:p-10 border border-white/10"
            style={{
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.4)',
            }}
          >
            {/* 标题区 */}
            <motion.div variants={fadeInUp} className="text-center mb-8">
              <motion.div className="inline-flex items-center gap-2 mb-3">
                <Stars className="w-4 h-4 text-yellow-400" />
                <span className="text-xs text-pink-300/90 tracking-widest uppercase">
                  Harness Dashboard
                </span>
              </motion.div>
              
              <motion.h1 className="text-3xl md:text-4xl font-bold text-white mb-3">
                AI驱动的开发流程管理
              </motion.h1>
              
              {/* 渐变下划线 */}
              <motion.div
                className="h-0.5 w-24 mx-auto mb-4 rounded-full"
                style={{
                  background: 'linear-gradient(90deg, #ff6b9d, #c44569, #6b5b95)',
                }}
              />
              
              <motion.p className="text-base text-gray-300 leading-relaxed">
                可视化监控AI Agent开发流程，实时追踪任务进度，智能对话交互
              </motion.p>
            </motion.div>

            {/* 按钮区 */}
            <motion.div variants={fadeInUp} className="flex justify-center gap-3 mb-8">
              <Link to="/chat">
                <motion.button
                  whileHover={{ scale: 1.05, boxShadow: '0 8px 25px rgba(255,107,157,0.4)' }}
                  whileTap={{ scale: 0.95 }}
                  className="px-6 py-2.5 rounded-full font-medium text-white flex items-center gap-2 text-sm"
                  style={{
                    background: 'linear-gradient(135deg, #ff6b9d, #c44569)',
                  }}
                >
                  开始对话
                  <ChevronRight className="w-4 h-4" />
                </motion.button>
              </Link>
              
              <Link to="/projects">
                <motion.button
                  whileHover={{ 
                    scale: 1.05,
                    borderColor: '#ff6b9d',
                  }}
                  whileTap={{ scale: 0.95 }}
                  className="px-6 py-2.5 rounded-full font-medium text-white border border-white/30 text-sm transition-all"
                >
                  查看项目
                </motion.button>
              </Link>
            </motion.div>

            {/* 功能卡片 */}
            <motion.div variants={fadeInUp} className="grid grid-cols-3 gap-4">
              {features.map((feature, idx) => (
                <motion.div
                  key={idx}
                  whileHover={{ 
                    y: -4, 
                    boxShadow: '0 15px 30px rgba(0,0,0,0.3)',
                  }}
                  className="backdrop-blur-sm bg-white/5 rounded-xl p-4 border border-white/5 transition-all cursor-pointer group text-center"
                >
                  <div className={`inline-flex p-2 rounded-lg mb-2 bg-gradient-to-r ${feature.gradient}`}>
                    <feature.icon className="w-4 h-4 text-white group-hover:scale-110 transition-transform" />
                  </div>
                  
                  <h3 className="text-sm font-bold text-white mb-1">{feature.title}</h3>
                  <p className="text-xs text-gray-400 leading-relaxed">{feature.description}</p>
                </motion.div>
              ))}
            </motion.div>

            {/* 底部 */}
            <motion.div variants={fadeInUp} className="text-center mt-6">
              <p className="text-xs text-white/40">
                Harness Dashboard v7.2 · Powered by OpenClaw
              </p>
            </motion.div>
          </motion.div>
        </motion.div>
      </div>
    </div>
  )
}