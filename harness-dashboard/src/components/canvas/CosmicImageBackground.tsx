import { motion } from 'framer-motion'

export default function CosmicImageBackground() {
  return (
    <div className="fixed inset-0 overflow-hidden" style={{ zIndex: -1 }}>
      {/* 深色渐变基底 */}
      <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-purple-950/50 to-slate-950" />

      {/* 星云图片层 1 - 紫色调 */}
      <motion.div
        initial={{ opacity: 0, scale: 1.1 }}
        animate={{ opacity: 0.4, scale: 1 }}
        transition={{ duration: 3 }}
        className="absolute inset-0"
      >
        <img
          src="https://images.unsplash.com/photo-1462331940025-744b28e8c56c?w=1920&q=80"
          alt="nebula"
          className="w-full h-full object-cover"
          style={{ filter: 'hue-rotate(280deg) saturate(1.5) brightness(0.6)' }}
        />
      </motion.div>

      {/* 星云图片层 2 - 蓝色调 */}
      <motion.div
        initial={{ opacity: 0, scale: 1.2 }}
        animate={{ opacity: 0.3, scale: 1 }}
        transition={{ duration: 4, delay: 0.5 }}
        className="absolute inset-0"
      >
        <img
          src="https://images.unsplash.com/photo-1506318600607-2a5c8f0b1f9c?w=1920&q=80"
          alt="galaxy"
          className="w-full h-full object-cover"
          style={{ filter: 'hue-rotate(200deg) saturate(1.3) brightness(0.5)' }}
        />
      </motion.div>

      {/* 星云图片层 3 - 粉色调 */}
      <motion.div
        initial={{ opacity: 0, scale: 1.15 }}
        animate={{ opacity: 0.25, scale: 1 }}
        transition={{ duration: 5, delay: 1 }}
        className="absolute inset-0"
      >
        <img
          src="https://images.unsplash.com/photo-1446776877080-cf1e8c8a8f8a?w=1920&q=80"
          alt="stars"
          className="w-full h-full object-cover"
          style={{ filter: 'hue-rotate(320deg) saturate(1.4) brightness(0.55)' }}
        />
      </motion.div>

      {/* 动态渐变叠加 */}
      <motion.div
        animate={{
          background: [
            'radial-gradient(ellipse at 20% 30%, rgba(147, 51, 234, 0.3) 0%, transparent 50%)',
            'radial-gradient(ellipse at 80% 70%, rgba(59, 130, 246, 0.3) 0%, transparent 50%)',
            'radial-gradient(ellipse at 50% 50%, rgba(236, 72, 153, 0.3) 0%, transparent 50%)',
            'radial-gradient(ellipse at 20% 30%, rgba(147, 51, 234, 0.3) 0%, transparent 50%)',
          ],
        }}
        transition={{ duration: 20, repeat: Infinity }}
        className="absolute inset-0"
      />

      {/* 暗角效果 */}
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-slate-950/60" />
    </div>
  )
}