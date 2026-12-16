/**
 * 项目相关路由
 * 迁移自 server.mjs
 */

import { FastifyInstance } from 'fastify'
import {
  WORKSPACE_DIR,
  PREVIEWABLE_EXTENSIONS,
  SPECIAL_PROJECTS,
  scanDirectory,
  getProjectDescription,
  countFiles,
  execCommand,
} from '../services/filesystem.js'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

const ALLOWED_COMMANDS = [
  'git status',
  'git log',
  'gsd headless query',
  'npm test',
  'cat CHANGELOG.md',
]

export async function projectRoutes(app: FastifyInstance) {
  // GET /api/projects - 获取项目列表
  app.get('/api/projects', {
    schema: {
      tags: ['Projects'],
      summary: '获取项目列表',
      response: {
        200: {
          type: 'object',
          properties: {
            count: { type: 'number' },
            projects: { type: 'array' },
          },
        },
      },
    },
  }, async (request, reply) => {
    try {
      const items = readdirSync(WORKSPACE_DIR)
      const projects: any[] = []

      for (const item of items) {
        if (item.startsWith('.')) continue
        if (item === 'claude-code-analysis') continue

        const projectPath = join(WORKSPACE_DIR, item)
        try {
          const stats = statSync(projectPath)
          if (!stats.isDirectory()) continue

          const hasPackageJson = existsSync(join(projectPath, 'package.json'))
          const hasReadme = existsSync(join(projectPath, 'README.md'))
          const hasGit = existsSync(join(projectPath, '.git'))

          if (!hasPackageJson && !hasReadme && !hasGit) continue

          const tree = scanDirectory(projectPath, 2)
          const fileCount = countFiles(tree)
          const description = getProjectDescription(projectPath)

          projects.push({
            name: item,
            description,
            fileCount,
            hasPackageJson,
            hasGit,
            path: projectPath,
            isSpecial: SPECIAL_PROJECTS[item] ? true : false,
          })
        } catch {
          // 忽略无法访问的目录
        }
      }

      // 添加特殊项目
      for (const [name, config] of Object.entries(SPECIAL_PROJECTS)) {
        if (!projects.find((p) => p.name === name)) {
          let totalFiles = 0
          for (const p of config.paths) {
            if (existsSync(p)) {
              totalFiles += countFiles(scanDirectory(p, 2))
            }
          }
          projects.push({
            name,
            description: name === 'memory-tdai' ? '四层记忆系统' : '特殊项目',
            fileCount: totalFiles,
            hasPackageJson: false,
            hasGit: false,
            path: config.paths[0],
            isSpecial: true,
          })
        }
      }

      projects.sort((a, b) => {
        if (a.hasPackageJson !== b.hasPackageJson) return a.hasPackageJson ? -1 : 1
        return a.name.localeCompare(b.name)
      })

      return { count: projects.length, projects }
    } catch (e: any) {
      return reply.status(500).send({ error: e.message })
    }
  })

  // GET /api/projects/:name - 获取项目详情
  app.get('/api/projects/:name', {
    schema: {
      tags: ['Projects'],
      summary: '获取项目详情（含文件树）',
      params: {
        type: 'object',
        properties: {
          name: { type: 'string' },
        },
      },
    },
  }, async (request, reply) => {
    const { name } = request.params as { name: string }

    try {
      // 特殊项目
      if (SPECIAL_PROJECTS[name]) {
        const special = SPECIAL_PROJECTS[name]
        const trees = special.paths.map((p, i) => ({
          label: special.labels[i],
          path: p,
          tree: scanDirectory(p, 5),
        }))

        return {
          name,
          description: '四层记忆系统',
          isSpecial: true,
          trees,
          path: special.paths[0],
        }
      }

      // 普通项目
      const projectPath = join(WORKSPACE_DIR, name)
      if (!existsSync(projectPath)) {
        return reply.status(404).send({ error: '项目不存在' })
      }

      const tree = scanDirectory(projectPath, 5)
      const description = getProjectDescription(projectPath)
      const changelogPath = join(projectPath, 'CHANGELOG.md')
      const hasChangelog = existsSync(changelogPath)
      const hasPackageJson = existsSync(join(projectPath, 'package.json'))
      const hasGit = existsSync(join(projectPath, '.git'))

      return {
        name,
        description,
        tree,
        path: projectPath,
        hasChangelog,
        changelog: hasChangelog ? readFileSync(changelogPath, 'utf-8').slice(0, 5000) : null,
        hasPackageJson,
        hasGit,
      }
    } catch (e: any) {
      return reply.status(500).send({ error: e.message })
    }
  })

  // GET /api/projects/:name/file - 获取文件内容
  app.get('/api/projects/:name/file', {
    schema: {
      tags: ['Files'],
      summary: '获取文件内容',
      querystring: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '文件路径' },
          force: { type: 'string', description: '强制预览 (1=启用)' },
        },
      },
      required: ['path'],
    },
  }, async (request, reply) => {
    const { name } = request.params as { name: string }
    const { path: filePath, force } = request.query as { path: string; force?: string }
    const forcePreview = force === '1'

    if (!filePath) {
      return reply.status(400).send({ error: '缺少 path 参数' })
    }

    try {
      let fullPath: string
      if (SPECIAL_PROJECTS[name]) {
        fullPath = filePath
      } else {
        fullPath = filePath.startsWith('/') ? filePath : join(WORKSPACE_DIR, name, filePath)
      }

      if (!existsSync(fullPath)) {
        return reply.status(404).send({ error: '文件不存在', requestedPath: fullPath })
      }

      const { extname } = await import('path')
      const ext = extname(fullPath)
      const stats = statSync(fullPath)

      if (!forcePreview && stats.size > 100000) {
        return {
          path: filePath,
          ext,
          content: `文件过大 (${Math.round(stats.size / 1024)}KB)，不支持预览`,
          previewable: false,
        }
      }

      const content = readFileSync(fullPath, 'utf-8')

      return {
        path: filePath,
        ext,
        content: forcePreview ? content : content.slice(0, 50000),
        previewable: PREVIEWABLE_EXTENSIONS.includes(ext) || forcePreview,
        truncated: !forcePreview && stats.size > 50000,
      }
    } catch (e: any) {
      return reply.status(500).send({ error: e.message })
    }
  })

  // POST /api/projects/:name/exec - 执行命令
  app.post('/api/projects/:name/exec', {
    schema: {
      tags: ['Projects'],
      summary: '在项目目录中执行命令（白名单限制）',
      params: {
        type: 'object',
        properties: {
          name: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        properties: {
          command: { type: 'string' },
        },
        required: ['command'],
      },
    },
  }, async (request, reply) => {
    const { name } = request.params as { name: string }
    const { command } = request.body as { command: string }

    if (!command) {
      return reply.status(400).send({ error: '缺少 command 参数' })
    }

    try {
      let cwd: string
      if (SPECIAL_PROJECTS[name]) {
        cwd = SPECIAL_PROJECTS[name].paths[0]
      } else {
        cwd = join(WORKSPACE_DIR, name)
      }

      if (!existsSync(cwd)) {
        return reply.status(404).send({ error: '项目不存在' })
      }

      const isAllowed = ALLOWED_COMMANDS.some((cmd) => command.startsWith(cmd))
      if (!isAllowed) {
        return reply.status(403).send({ error: '不允许执行此命令' })
      }

      const result = execCommand(command, cwd)
      return result
    } catch (e: any) {
      return reply.status(500).send({ error: e.message })
    }
  })
}
