import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Folder, File, ChevronRight, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

interface TreeNode {
  name: string
  type: 'folder' | 'file'
  children?: TreeNode[]
}

const mockProjects: TreeNode[] = [
  {
    name: 'harness-dashboard',
    type: 'folder',
    children: [
      { name: 'src', type: 'folder', children: [
        { name: 'components', type: 'folder' },
        { name: 'pages', type: 'folder' },
        { name: 'App.tsx', type: 'file' },
      ]},
      { name: 'package.json', type: 'file' },
    ],
  },
  {
    name: 'agent-dev-harness',
    type: 'folder',
    children: [
      { name: 'SKILL.md', type: 'file' },
      { name: 'commands', type: 'folder' },
    ],
  },
  {
    name: 'memory-4layer',
    type: 'folder',
    children: [
      { name: 'scripts', type: 'folder' },
      { name: 'docs', type: 'folder' },
    ],
  },
]

function TreeNode({ node, path }: { node: TreeNode; path: string }) {
  const [expanded, setExpanded] = useState(false)
  const fullPath = `${path}/${node.name}`

  if (node.type === 'folder') {
    return (
      <div>
        <motion.button
          whileHover={{ x: 4 }}
          onClick={() => setExpanded(!expanded)}
          className={cn(
            'flex items-center gap-2 w-full px-2 py-1.5',
            'hover:bg-white/10 rounded-lg text-[14px]',
            'transition-colors group'
          )}
        >
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-blue-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-blue-400" />
          )}
          <Folder className="w-4 h-4 text-blue-400 group-hover:text-blue-300" />
          <span className="text-slate-200 group-hover:text-white">{node.name}</span>
        </motion.button>

        <AnimatePresence>
          {expanded && node.children && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="pl-4 overflow-hidden"
            >
              {node.children.map((child) => (
                <TreeNode key={child.name} node={child} path={fullPath} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    )
  }

  return (
    <motion.div
      whileHover={{ x: 4 }}
      className={cn(
        'flex items-center gap-2 px-2 py-1.5',
        'hover:bg-white/10 rounded-lg text-[14px]',
        'transition-colors group'
      )}
    >
      <span className="w-4" />
      <File className="w-4 h-4 text-slate-500 group-hover:text-slate-300" />
      <span className="text-slate-400 group-hover:text-slate-200">{node.name}</span>
    </motion.div>
  )
}

export default function ProjectTree() {
  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      className={cn(
        'rounded-2xl p-4',
        'bg-white/5 dark:bg-slate-800/30',
        'backdrop-blur-xl',
        'border border-white/10'
      )}
    >
      <h3 className="text-[14px] font-semibold text-white mb-3 flex items-center gap-2">
        <Folder className="w-4 h-4 text-blue-400" />
        Project Structure
      </h3>
      <div className="space-y-1 max-h-64 overflow-y-auto">
        {mockProjects.map((project) => (
          <TreeNode key={project.name} node={project} path="" />
        ))}
      </div>
    </motion.div>
  )
}