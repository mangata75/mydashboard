import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowLeft, Folder, File, ChevronRight, ChevronDown,
  GitBranch, GitCommit, ScrollText, Activity, TestTube,
  Loader2, Send, MessageCircle
} from 'lucide-react'

// ============== 类型定义 ==============

interface FileNode {
  name: string
  type: 'folder' | 'file'
  ext?: string
  previewable?: boolean
  size?: number
  children?: FileNode[]
}

interface TreeData {
  label: string
  path: string
  tree: FileNode[]
}

interface ProjectDetail {
  name: string
  description: string
  isSpecial?: boolean
  tree?: FileNode[]
  trees?: TreeData[]
  path: string
  hasChangelog?: boolean
  changelog?: string | null
  hasPackageJson?: boolean
  hasGit?: boolean
}

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

// ============== 功能按钮配置（中文描述）==============

const ACTION_BUTTONS = [
  { 
    id: 'git-status', 
    label: 'Git 状态', 
    icon: GitBranch, 
    command: 'git status',
    runningText: '获取 Git 状态中...',
    successText: 'Git 状态获取成功',
    errorText: 'Git 状态获取失败'
  },
  { 
    id: 'git-log', 
    label: 'Git 提交记录', 
    icon: GitCommit, 
    command: 'git log --oneline -10',
    runningText: '获取提交记录中...',
    successText: '提交记录获取成功',
    errorText: '提交记录获取失败'
  },
  { 
    id: 'changelog', 
    label: '更新日志', 
    icon: ScrollText, 
    command: 'cat CHANGELOG.md',
    runningText: '读取更新日志中...',
    successText: '更新日志读取成功',
    errorText: '更新日志读取失败'
  },
  { 
    id: 'gsd-status', 
    label: 'GSD 项目状态', 
    icon: Activity, 
    command: 'gsd headless query',
    runningText: '查询 GSD 状态中...',
    successText: 'GSD 状态查询成功',
    errorText: 'GSD 状态查询失败'
  },
  { 
    id: 'npm-test', 
    label: '运行测试', 
    icon: TestTube, 
    command: 'npm test',
    runningText: '运行测试中...',
    successText: '测试运行完成',
    errorText: '测试运行失败'
  },
]

// ============== 文件树组件 ==============

function FileTreeView({
  items,
  onFileClick,
  selectedFile,
  pathPrefix = '',
  treeLabel
}: {
  items: FileNode[]
  onFileClick: (name: string, path: string, previewable: boolean) => void
  selectedFile: string | null
  pathPrefix?: string
  treeLabel?: string
}) {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set())

  const toggleFolder = (fullPath: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev)
      if (next.has(fullPath)) next.delete(fullPath)
      else next.add(fullPath)
      return next
    })
  }

  const renderTree = (items: FileNode[], parentPath = ''): React.ReactNode => {
    return items.map((item) => {
      const fullPath = parentPath ? `${parentPath}/${item.name}` : item.name

      if (item.type === 'folder') {
        const isExpanded = expandedFolders.has(fullPath)
        return (
          <div key={fullPath}>
            <button
              onClick={() => toggleFolder(fullPath)}
              className="flex items-center gap-1.5 w-full px-2 py-1 hover:bg-white/10 rounded text-xs transition-colors"
            >
              {isExpanded
                ? <ChevronDown className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                : <ChevronRight className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              }
              <Folder className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className="text-slate-200 truncate">{item.name}</span>
            </button>
            <AnimatePresence>
              {isExpanded && item.children && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="pl-4 overflow-hidden"
                >
                  {renderTree(item.children, fullPath)}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )
      }

      const isSelected = selectedFile === fullPath
      return (
        <button
          key={fullPath}
          onClick={() => onFileClick(item.name, fullPath, item.previewable || false)}
          className={`flex items-center gap-1.5 w-full px-2 py-1 rounded text-xs transition-colors ${
            isSelected ? 'bg-pink-500/20 text-pink-300' : 'hover:bg-white/10'
          }`}
        >
          <span className="w-3.5 shrink-0" />
          <File className={`w-3.5 h-3.5 shrink-0 ${item.previewable ? 'text-green-400' : 'text-slate-500'}`} />
          <span className={`truncate ${item.previewable ? 'text-slate-200' : 'text-slate-500'}`}>{item.name}</span>
        </button>
      )
    })
  }

  return (
    <div>
      {treeLabel && (
        <div className="px-2 py-1.5 text-xs font-semibold text-pink-300 uppercase tracking-wider border-b border-white/10 mb-1">
          {treeLabel}
        </div>
      )}
      {renderTree(items, pathPrefix)}
    </div>
  )
}

// ============== 主页面 ==============

export default function ProjectDetailPage() {
  const { name } = useParams<{ name: string }>()
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  /**
   * 获取 API base path（包含 token hash）
   */
  const getApiBase = useCallback(() => {
    const match = window.location.pathname.match(/^(\/[a-f0-9]{64})/)
    return match ? match[1] : ''
  }, [])

  // 文件预览
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [fileContent, setFileContent] = useState<string | null>(null)
  const [fileLoading, setFileLoading] = useState(false)
  const [fileTooLarge, setFileTooLarge] = useState(false)
  const [fileSizeKB, setFileSizeKB] = useState(0)

  // 命令执行
  const [execOutput, setExecOutput] = useState<string | null>(null)
  const [execStatus, setExecStatus] = useState<'idle' | 'running' | 'success' | 'error'>('idle')
  const [execMessage, setExecMessage] = useState<string>('')
  const [actionsExpanded, setActionsExpanded] = useState(false)

  // AI 对话
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [chatSending, setChatSending] = useState(false)
  const [chatLoading, setChatLoading] = useState(false)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // 加载项目详情
  useEffect(() => {
    const apiBase = getApiBase()
    fetch(`${apiBase}/api/projects/${name}`)
      .then(res => res.json())
      .then(data => {
        setProject(data)
        setLoading(false)
      })
      .catch(err => {
        setError(err.message)
        setLoading(false)
      })
  }, [name, getApiBase])

  // 加载历史对话记录
  useEffect(() => {
    setChatLoading(true)
    const apiBase = getApiBase()
    fetch(`${apiBase}/api/sessions/dashboard/messages`)
      .then(res => res.json())
      .then(data => {
        if (data.messages && data.messages.length > 0) {
          const history: ChatMessage[] = []
          for (const msg of data.messages.slice(-50)) { // 最近50条
            if (msg.role === 'user' || msg.role === 'assistant') {
              // 解析消息内容
              let contentText = ''
              if (typeof msg.content === 'string') {
                contentText = msg.content
              } else if (Array.isArray(msg.content)) {
                // 提取所有 text 类型的内容
                for (const block of msg.content) {
                  if (block.type === 'text' && block.text) {
                    contentText += block.text
                  } else if (block.type === 'thinking' && block.thinking) {
                    contentText += `[思考: ${block.thinking.slice(0, 100)}...]`
                  } else if (block.type === 'toolCall') {
                    contentText += `[调用工具: ${block.name}]`
                  }
                }
              } else if (msg.content?.text) {
                contentText = msg.content.text
              }
              
              if (contentText) {
                history.push({
                  role: msg.role,
                  content: contentText,
                  timestamp: msg.timestamp || Date.now()
                })
              }
            }
          }
          setChatMessages(history)
        }
        setChatLoading(false)
      })
      .catch(() => {
        setChatLoading(false)
      })
  }, [getApiBase])

  // 点击文件
  const handleFileClick = useCallback(async (_fileName: string, filePath: string, previewable: boolean) => {
    setSelectedFile(filePath)
    setFileTooLarge(false)
    setFileSizeKB(0)
    if (!previewable) {
      setFileContent(null)
      return
    }

    setFileLoading(true)
    try {
      // 构建完整路径
      let fullPath = filePath
      if (project && !project.isSpecial) {
        // 普通项目，需要加上项目根路径
        if (!filePath.startsWith(project.path)) {
          fullPath = `${project.path}/${filePath}`
        }
      }
      
      const apiBase = getApiBase()
      const res = await fetch(`${apiBase}/api/projects/${name}/file?path=${encodeURIComponent(fullPath)}`)
      const data = await res.json()
      if (data.previewable) {
        setFileContent(data.content)
      } else {
        // 检查是否是文件过大
        const content = data.content || ''
        const sizeMatch = content.match(/文件过大 \((\d+)KB\)/)
        if (sizeMatch) {
          setFileTooLarge(true)
          setFileSizeKB(parseInt(sizeMatch[1]))
          setFileContent(null)
        } else {
          setFileContent(content || '无法预览此文件')
        }
      }
    } catch (err) {
      setFileContent('文件加载失败: ' + (err instanceof Error ? err.message : String(err)))
    }
    setFileLoading(false)
  }, [name, project, getApiBase])

  // 强制预览大文件（预览全部内容）
  const handleForcePreview = useCallback(async () => {
    if (!selectedFile) return
    setFileLoading(true)
    setFileTooLarge(false)
    try {
      let fullPath = selectedFile
      if (project && !project.isSpecial) {
        if (!selectedFile.startsWith(project.path)) {
          fullPath = `${project.path}/${selectedFile}`
        }
      }
      const apiBase = getApiBase()
      const res = await fetch(`${apiBase}/api/projects/${name}/file?path=${encodeURIComponent(fullPath)}&force=1`)
      const data = await res.json()
      setFileContent(data.content || '无法加载文件')
    } catch (err) {
      setFileContent('加载失败: ' + (err instanceof Error ? err.message : String(err)))
    }
    setFileLoading(false)
  }, [name, project, selectedFile, getApiBase])

  // 执行命令（带中文状态）
  const handleExec = useCallback(async (btn: typeof ACTION_BUTTONS[0]) => {
    setExecStatus('running')
    setExecMessage(btn.runningText)
    setExecOutput(null)
    
    try {
      const apiBase = getApiBase()
      const res = await fetch(`${apiBase}/api/projects/${name}/exec`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: btn.command })
      })
      const data = await res.json()
      
      if (data.success) {
        setExecStatus('success')
        setExecMessage(btn.successText)
      } else {
        setExecStatus('error')
        setExecMessage(btn.errorText)
      }
      setExecOutput(data.output || '无输出')
    } catch (err) {
      setExecStatus('error')
      setExecMessage(btn.errorText)
      setExecOutput('错误: ' + (err instanceof Error ? err.message : String(err)))
    }
  }, [name, getApiBase])

  // 发送聊天消息
  const handleSendChat = useCallback(async () => {
    if (!chatInput.trim() || chatSending) return

    const userMessage = chatInput.trim()
    setChatInput('')
    setChatMessages(prev => [...prev, { role: 'user', content: userMessage, timestamp: Date.now() }])
    setChatSending(true)

    try {
      // 构建完整的项目上下文
      const projectName = project?.name || name
      
      // 项目路径（相对 workspace）
      const projectPath = project?.path?.replace('/root/.openclaw/workspace/', '') || projectName
      
      // 当前选中的文件
      const currentFile = selectedFile ? `当前查看文件: ${selectedFile}` : ''
      
      // 目录树摘要（前3层）
      let treeSummary = ''
      if (project?.tree) {
        const dirs: string[] = []
        const files: string[] = []
        for (const node of project.tree.slice(0, 10)) {
          if (node.type === 'folder') dirs.push(node.name)
          else files.push(node.name)
        }
        if (dirs.length > 0) treeSummary += `主要目录: ${dirs.slice(0, 5).join(', ')}`
        if (files.length > 0) treeSummary += ` | 根文件: ${files.slice(0, 5).join(', ')}`
      }
      
      // 技术栈（从 package.json 推断）
      let techStack = ''
      if (project?.hasPackageJson) {
        techStack = 'Node.js/TypeScript 项目'
      }
      if (project?.hasGit) {
        techStack += ', 有 Git'
      }
      
      // 组合完整上下文
      // 提取最新版本更新日志（只取第一个版本段落）
      let latestChangelog = ''
      if (project?.hasChangelog && project.changelog) {
        const lines = project.changelog.split('\n')
        let started = false
        let content: string[] = []
        for (const line of lines) {
          if (line.startsWith('## ')) {
            if (started) break // 遇到第二个版本标题，停止
            started = true
            content.push(line)
          } else if (started) {
            content.push(line)
          }
        }
        latestChangelog = content.join(' ').slice(0, 300)
      }
      
      const contextParts = [
        `[项目: ${projectName}]`,
        `[路径: ${projectPath}]`,
        project?.description ? `[简介: ${project.description.slice(0, 100)}]` : '',
        techStack ? `[技术栈: ${techStack}]` : '',
        treeSummary ? `[${treeSummary}]` : '',
        currentFile,
        latestChangelog ? `[更新日志: ${latestChangelog}]` : '',
      ].filter(Boolean)
      
      const fullMessage = `${contextParts.join(' ')}\n${userMessage}`

      const apiBase = getApiBase()
      const res = await fetch(`${apiBase}/api/sessions/dashboard/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: fullMessage })
      })
      const data = await res.json()

      if (data.success) {
        setChatMessages(prev => [...prev, {
          role: 'assistant',
          content: '✅ 消息已发送，等待回复...',
          timestamp: Date.now()
        }])
      } else {
        setChatMessages(prev => [...prev, {
          role: 'assistant',
          content: '❌ 发送失败',
          timestamp: Date.now()
        }])
      }
    } catch (err) {
      setChatMessages(prev => [...prev, {
        role: 'assistant',
        content: '❌ 发送失败: ' + (err instanceof Error ? err.message : String(err)),
        timestamp: Date.now()
      }])
    }
    setChatSending(false)
  }, [chatInput, chatSending, name, project, selectedFile, getApiBase])

  // 自动滚动
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages])

  // 渲染 Markdown（暂不使用，改用纯文本）
  // const renderMarkdown = (content: string) => {
  //   try {
  //     return { __html: marked(content) }
  //   } catch {
  //     return { __html: `<pre>${content}</pre>` }
  //   }
  // }

  // 处理键盘事件（Enter发送，Shift+Enter换行）
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSendChat()
    }
    // Shift+Enter 默认行为是换行
  }

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-gradient-to-br from-[#0a0a1a] via-[#1a1a2e] to-[#0f0f23]">
        <Loader2 className="w-8 h-8 text-pink-400 animate-spin" />
        <span className="ml-3 text-gray-400">加载项目...</span>
      </div>
    )
  }

  if (error || !project) {
    return (
      <div className="h-screen flex items-center justify-center bg-gradient-to-br from-[#0a0a1a] via-[#1a1a2e] to-[#0f0f23]">
        <div className="text-center">
          <p className="text-red-400 mb-4">加载失败: {error}</p>
          <Link to="/projects" className="text-pink-400 hover:underline">返回项目列表</Link>
        </div>
      </div>
    )
  }

  return (
    <div className="h-screen flex flex-col bg-gradient-to-br from-[#0a0a1a] via-[#1a1a2e] to-[#0f0f23]">
      {/* 顶部栏 */}
      <header className="flex-shrink-0 h-12 flex items-center justify-between px-4 border-b border-white/10 bg-black/40 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <Link to="/projects">
            <motion.button
              whileHover={{ x: -3 }}
              className="flex items-center gap-1 text-white/70 hover:text-white transition-colors text-sm"
            >
              <ArrowLeft className="w-4 h-4" />
              返回
            </motion.button>
          </Link>
          <div className="h-4 w-px bg-white/20" />
          <h1 className="text-sm font-bold text-white">{project.name}</h1>
          <span className="text-xs text-gray-500 hidden sm:inline">{project.description?.slice(0, 30)}</span>
        </div>
      </header>

      {/* 主内容区 - 左右分栏 */}
      <div className="flex-1 flex min-h-0">
        {/* ====== 左侧：目录树 + 文件预览 ====== */}
        <div className="w-[55%] flex flex-col border-r border-white/10">
          {/* 目录树 */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3">
            {project.isSpecial && project.trees ? (
              project.trees.map((treeData, idx) => (
                <div key={idx} className={idx > 0 ? 'mt-4' : ''}>
                  <FileTreeView
                    items={treeData.tree}
                    onFileClick={handleFileClick}
                    selectedFile={selectedFile}
                    pathPrefix={treeData.path}
                    treeLabel={treeData.label}
                  />
                </div>
              ))
            ) : (
              <FileTreeView
                items={project.tree || []}
                onFileClick={handleFileClick}
                selectedFile={selectedFile}
                pathPrefix={project.path}
              />
            )}
          </div>

          {/* 文件预览区 */}
          <div className="h-[40%] border-t border-white/10 flex flex-col min-h-0">
            <div className="flex-shrink-0 px-3 py-2 border-b border-white/5 flex items-center gap-2">
              <File className="w-3.5 h-3.5 text-green-400" />
              <span className="text-xs text-slate-300 truncate flex-1">
                {selectedFile ? selectedFile.split('/').pop() : '点击文件预览'}
              </span>
              {selectedFile && !fileContent && !fileLoading && !fileTooLarge && (
                <span className="text-xs text-slate-500">不支持预览</span>
              )}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3">
              {fileLoading ? (
                <div className="flex items-center justify-center h-full">
                  <Loader2 className="w-4 h-4 text-pink-400 animate-spin" />
                </div>
              ) : fileContent ? (
                <pre className="text-xs text-slate-200 whitespace-pre-wrap font-mono leading-relaxed overflow-auto">
                  {fileContent}
                </pre>
              ) : fileTooLarge ? (
                <div className="flex flex-col items-center justify-center h-full gap-3">
                  <div className="text-center">
                    <p className="text-xs text-yellow-400 mb-1">⚠️ 文件过大 ({fileSizeKB}KB)</p>
                    <p className="text-xs text-slate-500">预览可能影响性能</p>
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={handleForcePreview}
                    className="px-4 py-2 rounded-lg bg-pink-500/20 hover:bg-pink-500/30 border border-pink-500/30 text-pink-300 text-xs transition-colors"
                  >
                    手动预览
                  </motion.button>
                </div>
              ) : (
                <div className="flex items-center justify-center h-full text-xs text-slate-500">
                  点击左侧文件进行预览
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ====== 右侧：功能按钮 + 对话框 ====== */}
        <div className="flex-1 flex flex-col min-h-0">
          {/* 功能按钮区（可折叠） */}
          <div className="flex-shrink-0 p-3 border-b border-white/10">
            <motion.button
              onClick={() => setActionsExpanded(!actionsExpanded)}
              className="flex items-center justify-between w-full px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 transition-colors"
            >
              <span className="flex items-center gap-2 text-sm font-medium">
                <Activity className="w-4 h-4 text-pink-400" />
                项目操作
              </span>
              <ChevronDown 
                className={`w-4 h-4 transition-transform ${actionsExpanded ? 'rotate-180' : ''}`} 
              />
            </motion.button>

            <AnimatePresence>
              {actionsExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    {ACTION_BUTTONS.map((btn) => (
                      <motion.button
                        key={btn.id}
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => handleExec(btn)}
                        disabled={execStatus === 'running'}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white text-xs transition-all disabled:opacity-50"
                      >
                        <btn.icon className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                        <span className="truncate">{btn.label}</span>
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 命令输出 */}
            <AnimatePresence>
              {execStatus !== 'idle' && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="mt-2 overflow-hidden"
                >
                  <div className={`text-xs px-2 py-1 rounded ${
                    execStatus === 'running' ? 'bg-yellow-500/20 text-yellow-400' :
                    execStatus === 'success' ? 'bg-green-500/20 text-green-400' :
                    'bg-red-500/20 text-red-400'
                  }`}>
                    {execStatus === 'running' && <Loader2 className="w-3 h-3 animate-spin inline mr-1" />}
                    {execMessage}
                  </div>
                  {execOutput && (
                    <pre className="mt-1 text-xs text-slate-300 bg-black/40 rounded-lg p-2 whitespace-pre-wrap font-mono max-h-40 overflow-y-auto">
                      {execOutput}
                    </pre>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* AI 对话框 */}
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex-shrink-0 px-3 py-2 border-b border-white/5 flex items-center gap-2">
              <MessageCircle className="w-3.5 h-3.5 text-pink-400" />
              <span className="text-xs text-slate-300">AI 对话</span>
              <span className="text-xs text-slate-600 ml-auto">
                {chatLoading ? '加载历史...' : `共 ${chatMessages.length} 条`}
              </span>
            </div>

            {/* 消息列表 */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
              {chatMessages.length === 0 && !chatLoading && (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center text-xs text-slate-500">
                    <p>与 AI 助手对话</p>
                    <p className="mt-1 text-slate-600">自动注入项目上下文</p>
                  </div>
                </div>
              )}
              {chatMessages.map((msg, idx) => (
                <div key={idx} className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div 
                    className={`max-w-[85%] px-3 py-2 rounded-xl text-xs whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-pink-500/20 text-pink-200 border border-pink-500/30'
                        : 'bg-white/5 text-slate-200 border border-white/10'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              ))}
              {chatSending && (
                <div className="flex gap-2 justify-start">
                  <div className="px-3 py-2 rounded-xl text-xs bg-white/5 text-slate-400 border border-white/10">
                    <Loader2 className="w-3 h-3 animate-spin inline mr-1" />
                    思考中...
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* 输入框（支持多行，只允许点击发送） */}
            <div className="flex-shrink-0 p-3 border-t border-white/10">
              <div className="flex gap-2">
                <textarea
                  ref={textareaRef}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="输入消息... (Shift+Enter换行，Enter发送)"
                  rows={2}
                  className="flex-1 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white text-xs placeholder-slate-600 focus:border-pink-500/50 focus:outline-none resize-none"
                />
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={handleSendChat}
                  disabled={chatSending || !chatInput.trim()}
                  className="h-auto px-4 flex items-center justify-center rounded-lg bg-gradient-to-r from-pink-500 to-purple-600 text-white disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                </motion.button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
