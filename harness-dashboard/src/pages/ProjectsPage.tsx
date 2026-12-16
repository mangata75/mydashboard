import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowLeft, Folder, FileText, ChevronRight, Loader2, GitBranch, Package } from 'lucide-react'

interface Project {
  name: string
  description: string
  fileCount: number
  hasPackageJson: boolean
  hasGit: boolean
  path: string
  isSpecial: boolean
}

const fadeInUp = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.5 },
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const getApiBase = useCallback(() => {
    const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
    return match ? match[1] : ''
  }, [])

  useEffect(() => {
    const apiBase = getApiBase()
    fetch(`${apiBase}/api/projects`)
      .then(res => res.json())
      .then(data => {
        setProjects(data.projects || [])
        setLoading(false)
      })
      .catch(e => {
        setError(e.message)
        setLoading(false)
      })
  }, [getApiBase])

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-[#0a0a1a] via-[#1a1a2e] to-[#0f0f23]">
      <div className="relative z-10 min-h-screen px-4 py-8">
        <div className="max-w-4xl mx-auto">
          {/* 返回按钮 */}
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-6">
            <Link to="/">
              <motion.button
                whileHover={{ x: -5 }}
                className="flex items-center gap-2 text-white/70 hover:text-white transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                返回首页
              </motion.button>
            </Link>
          </motion.div>

          {/* 标题 */}
          <motion.div variants={fadeInUp} initial="initial" animate="animate" className="mb-8">
            <h1 className="text-3xl font-bold text-white mb-2">项目列表</h1>
            <p className="text-gray-400">查看所有项目状态和目录结构</p>
          </motion.div>

          {/* 加载状态 */}
          {loading && (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="w-8 h-8 text-pink-400 animate-spin" />
              <span className="ml-3 text-gray-400">加载中...</span>
            </div>
          )}

          {/* 错误状态 */}
          {error && (
            <div className="text-center py-20 text-red-400">
              加载失败: {error}
            </div>
          )}

          {/* 项目卡片 */}
          {!loading && !error && (
            <motion.div
              initial="initial"
              animate="animate"
              variants={{ animate: { transition: { staggerChildren: 0.1 } } }}
              className="space-y-4"
            >
              {projects.map((project) => (
                <Link key={project.name} to={`/project/${project.name}`}>
                  <motion.div
                    variants={fadeInUp}
                    whileHover={{ x: 10, boxShadow: '0 0 30px rgba(255,0,102,0.2)' }}
                    className="backdrop-blur-md bg-black/40 rounded-2xl p-6 border border-white/10 cursor-pointer group"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-start gap-4">
                        <div className="p-3 rounded-xl bg-gradient-to-br from-pink-500/20 to-purple-500/20">
                          <Folder className="w-6 h-6 text-pink-400" />
                        </div>
                        <div>
                          <h3 className="text-lg font-bold text-white group-hover:text-pink-300 transition-colors flex items-center gap-2">
                            {project.name}
                            {project.isSpecial && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-500/20 text-yellow-400">
                                特殊项目
                              </span>
                            )}
                          </h3>
                          <p className="text-sm text-gray-400 mt-1">{project.description}</p>
                          <div className="flex items-center gap-4 mt-3 text-xs text-gray-500">
                            <span className="flex items-center gap-1">
                              <FileText className="w-3 h-3" />
                              {project.fileCount} 文件
                            </span>
                            {project.hasPackageJson && (
                              <span className="flex items-center gap-1 text-blue-400">
                                <Package className="w-3 h-3" />
                                npm
                              </span>
                            )}
                            {project.hasGit && (
                              <span className="flex items-center gap-1 text-green-400">
                                <GitBranch className="w-3 h-3" />
                                git
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-gray-500 group-hover:text-pink-400 transition-colors" />
                    </div>
                  </motion.div>
                </Link>
              ))}
            </motion.div>
          )}

          {/* 空状态 */}
          {!loading && !error && projects.length === 0 && (
            <div className="text-center py-20 text-gray-400">
              暂无项目
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
