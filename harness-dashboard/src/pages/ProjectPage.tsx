import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowLeft, Folder, File, ChevronRight, ChevronDown, MessageCircle,
  CheckCircle2, Settings, GitBranch,
  LayoutDashboard, ListTodo, FolderTree, Sparkles
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'

// Mock 项目数据
const projectData = {
  'harness-dashboard': {
    name: 'Harness Dashboard',
    description: 'Harness 框架可视化状态面板',
    phase: 'ship',
    progress: 100,
    tasks: [
      { id: 'T-001', title: '初始化项目', status: 'completed', wave: 0 },
      { id: 'T-002', title: '配置 Tailwind', status: 'completed', wave: 0 },
      { id: 'T-006', title: '流程图组件', status: 'completed', wave: 1 },
      { id: 'T-011', title: '任务列表组件', status: 'completed', wave: 2 },
      { id: 'T-018', title: '样式优化', status: 'completed', wave: 4 },
    ],
    gates: [
      { id: 'P-G01', name: '需求文档', status: 'passed' },
      { id: 'E-G01', name: '源代码', status: 'passed' },
      { id: 'V-G01', name: '构建测试', status: 'passed' },
      { id: 'S-G01', name: '发布审批', status: 'passed' },
    ],
    files: [
      { name: 'src', type: 'folder', children: [
        { name: 'components', type: 'folder', children: [
          { name: 'Layout.tsx', type: 'file' },
          { name: 'FlowDiagram.tsx', type: 'file' },
          { name: 'GateCard.tsx', type: 'file' },
          { name: 'TaskList.tsx', type: 'file' },
        ]},
        { name: 'hooks', type: 'folder', children: [
          { name: 'useHarnessData.ts', type: 'file' },
          { name: 'useTheme.ts', type: 'file' },
        ]},
        { name: 'App.tsx', type: 'file' },
        { name: 'main.tsx', type: 'file' },
      ]},
      { name: 'docs', type: 'folder', children: [
        { name: 'REQUIREMENTS.md', type: 'file' },
        { name: 'DESIGN.md', type: 'file' },
      ]},
      { name: 'package.json', type: 'file' },
      { name: 'README.md', type: 'file' },
    ],
  },
}

const stages = ['plan', 'execute', 'verify', 'ship'] as const
const stageLabels = { plan: 'Plan', execute: 'Execute', verify: 'Verify', ship: 'Ship' }
const stageColors = {
  plan: 'from-blue-500 to-blue-600',
  execute: 'from-green-500 to-emerald-600',
  verify: 'from-yellow-500 to-orange-600',
  ship: 'from-purple-500 to-pink-600',
}

export default function ProjectPage() {
  const { name } = useParams<{ name: string }>()
  const project = projectData[name as keyof typeof projectData] || projectData['harness-dashboard']
  const [activeTab, setActiveTab] = useState<'overview' | 'files' | 'chat'>('overview')
  const [expandedFolders, setExpandedFolders] = useState<string[]>(['src'])

  const toggleFolder = (path: string) => {
    setExpandedFolders(prev => 
      prev.includes(path) ? prev.filter(p => p !== path) : [...prev, path]
    )
  }

  const renderFileTree = (items: any[], path = ''): React.ReactNode => {
    return items.map((item) => {
      const fullPath = path ? `${path}/${item.name}` : item.name
      const isExpanded = expandedFolders.includes(fullPath)
      
      if (item.type === 'folder') {
        return (
          <div key={fullPath}>
            <button
              onClick={() => toggleFolder(fullPath)}
              className="flex items-center gap-2 w-full px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-sm transition-colors"
            >
              {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              <Folder className="w-4 h-4 text-blue-500" />
              <span>{item.name}</span>
            </button>
            <AnimatePresence>
              {isExpanded && item.children && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="pl-4 overflow-hidden"
                >
                  {renderFileTree(item.children, fullPath)}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )
      }
      
      return (
        <div key={fullPath} className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-sm">
          <span className="w-4" />
          <File className="w-4 h-4 text-slate-500" />
          <span>{item.name}</span>
        </div>
      )
    })
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-purple-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Link to="/">
                <Button variant="ghost" size="icon">
                  <ArrowLeft className="w-5 h-5" />
                </Button>
              </Link>
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">{project.name}</h1>
                <p className="text-sm text-slate-500">{project.description}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="gap-2">
                <Settings className="w-4 h-4" />
                设置
              </Button>
              <Link to="/chat">
                <Button size="sm" className="gap-2">
                  <Sparkles className="w-4 h-4" />
                  对话
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* Tabs */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
        <div className="flex gap-2">
          {[
            { id: 'overview', icon: LayoutDashboard, label: '概览' },
            { id: 'files', icon: FolderTree, label: '目录' },
            { id: 'chat', icon: MessageCircle, label: '对话' },
          ].map((tab) => (
            <Button
              key={tab.id}
              variant={activeTab === tab.id ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className="gap-2"
            >
              <tab.icon className="w-4 h-4" />
              {tab.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
        <AnimatePresence mode="wait">
          {activeTab === 'overview' && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="grid grid-cols-1 lg:grid-cols-3 gap-6"
            >
              {/* Flow Diagram */}
              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <GitBranch className="w-5 h-5 text-blue-500" />
                    开发流程
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between py-8">
                    {stages.map((stage, i) => (
                      <div key={stage} className="flex items-center">
                        <motion.div
                          whileHover={{ scale: 1.05 }}
                          className={`w-20 h-20 rounded-2xl bg-gradient-to-br ${stageColors[stage]} flex items-center justify-center text-white font-bold shadow-xl cursor-pointer`}
                        >
                          {stageLabels[stage]}
                        </motion.div>
                        {i < stages.length - 1 && (
                          <div className="w-12 h-1 bg-gradient-to-r from-slate-300 to-slate-200 dark:from-slate-700 dark:to-slate-600 mx-2 rounded-full" />
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Progress */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <ListTodo className="w-5 h-5 text-green-500" />
                    任务进度
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    <div className="text-center py-4">
                      <div className="text-4xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
                        {project.progress}%
                      </div>
                      <p className="text-sm text-slate-500 mt-1">完成进度</p>
                    </div>
                    <Progress value={project.progress} />
                    <div className="pt-4 space-y-2">
                      {project.tasks.slice(0, 5).map((task) => (
                        <div key={task.id} className="flex items-center gap-2 text-sm">
                          <CheckCircle2 className="w-4 h-4 text-green-500" />
                          <span className="flex-1 truncate">{task.title}</span>
                          <Badge variant="outline" className="text-xs">W{task.wave}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Gates */}
              <Card className="lg:col-span-3">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-purple-500" />
                    Gate 检查
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {project.gates.map((gate) => (
                      <motion.div
                        key={gate.id}
                        whileHover={{ scale: 1.02 }}
                        className="p-4 rounded-xl bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5 text-green-500" />
                          <span className="font-medium">{gate.name}</span>
                        </div>
                        <p className="text-xs text-green-600 dark:text-green-400 mt-1">{gate.id}</p>
                      </motion.div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {activeTab === 'files' && (
            <motion.div
              key="files"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <FolderTree className="w-5 h-5 text-blue-500" />
                    项目目录
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-4">
                    {renderFileTree(project.files)}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {activeTab === 'chat' && (
            <motion.div
              key="chat"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Card className="h-[600px] flex flex-col">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MessageCircle className="w-5 h-5 text-purple-500" />
                    与 Harness 对话
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex-1 overflow-y-auto">
                  <div className="space-y-4">
                    <div className="flex gap-3">
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center text-white text-sm">
                        H
                      </div>
                      <div className="flex-1 p-3 rounded-xl bg-slate-100 dark:bg-slate-800">
                        <p className="text-sm">你好！我是 Harness AI 助手。我可以帮你：</p>
                        <ul className="text-sm mt-2 space-y-1 text-slate-600 dark:text-slate-400">
                          <li>• 查询项目状态</li>
                          <li>• 执行开发命令</li>
                          <li>• 分析任务进度</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </CardContent>
                <div className="p-4 border-t border-slate-200 dark:border-slate-700">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="输入消息..."
                      className="flex-1 h-10 px-4 rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:border-blue-500 focus:outline-none"
                    />
                    <Button>发送</Button>
                  </div>
                </div>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
