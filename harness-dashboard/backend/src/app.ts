import Fastify from 'fastify'
import cors from '@fastify/cors'
import dotenv from 'dotenv'
import { readFileSync, existsSync } from 'fs'
import { join, extname } from 'path'
import { registerSwagger } from './plugins/swagger.js'
import { registerErrorHandler } from './plugins/errorHandler.js'
import { healthRoutes } from './routes/health.js'
import { authRoutes } from './routes/auth.js'
import { sessionRoutes } from './routes/sessions.js'
import { projectRoutes } from './routes/projects.js'
import { taskRoutes } from './routes/tasks.js'
import { validateAccess, validateSessionToken, ACCESS_HASH } from './services/auth.js'
import { initGateway, closeGateway } from './services/gateway.js'

// 加载环境变量
dotenv.config()

const PORT = parseInt(process.env.PORT || '51015')
const HOST = process.env.HOST || '0.0.0.0'
const DIST_DIR = '/root/.openclaw/workspace/harness-dashboard/dist'

const app = Fastify({
  logger: {
    level: process.env.NODE_ENV === 'development' ? 'debug' : 'info',
  },
})

// MIME types
const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
}

// 登录页面 HTML
const LOGIN_HTML = `<!DOCTYPE html>
<html>
<head>
  <title>Harness Dashboard - Login</title>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #1a1a2e; color: white; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
    .login-box { background: #16213e; padding: 40px; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.3); max-width: 400px; }
    h1 { margin: 0 0 20px; font-size: 24px; }
    input { width: 100%; padding: 12px; border: 1px solid #0f3460; border-radius: 6px; background: #0f3460; color: white; font-size: 14px; margin: 10px 0; box-sizing: border-box; }
    button { width: 100%; padding: 12px; border: none; border-radius: 6px; background: #e94560; color: white; font-size: 16px; cursor: pointer; margin-top: 10px; }
    button:hover { background: #ff6b6b; }
    .error { color: #ff6b6b; margin-top: 10px; }
    .hint { color: #888; font-size: 12px; margin-top: 20px; }
  </style>
</head>
<body>
  <div class="login-box">
    <h1>🦞 Harness Dashboard</h1>
    <p>请输入访问 Token</p>
    <input type="password" id="token" placeholder="Access Token" autofocus>
    <button onclick="login()">登录</button>
    <div id="error" class="error"></div>
    <div class="hint">提示: Token = SHA256(Gateway Token + Salt)</div>
  </div>
  <script>
    async function login() {
      const token = document.getElementById('token').value.trim();
      const error = document.getElementById('error');
      if (!token) { error.textContent = '请输入 Token'; return; }
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token })
        });
        const data = await res.json();
        if (data.success) {
          window.location.href = '/' + data.sessionToken + '/';
        } else {
          error.textContent = data.error || 'Token 无效';
        }
      } catch (e) {
        error.textContent = '登录失败';
      }
    }
    document.getElementById('token').addEventListener('keypress', function(e) {
      if (e.key === 'Enter') login();
    });
  </script>
</body>
</html>`

// 解析认证 token（从 URL hash、query param 或 cookie）
function extractToken(url: string, cookies?: string): { token: string | null; cleanUrl: string } {
  // 1. 检查 URL path 中的 hash token（如 /:hash/workspace）
  const hashMatch = url.match(/^\/([a-f0-9]{64})(\/[^\?]*)?/)
  if (hashMatch) {
    return {
      token: hashMatch[1],
      cleanUrl: (hashMatch[2] || '/') + (url.includes('?') ? url.slice(url.indexOf('?')) : ''),
    }
  }

  // 2. 检查 query 参数中的 token
  const queryMatch = url.match(/[?&]token=([a-f0-9]+)/)
  if (queryMatch) {
    const token = queryMatch[1]
    const parts = url.split('?')
    const params = new URLSearchParams(parts[1] || '')
    params.delete('token')
    const remainingQuery = params.toString()
    return {
      token,
      cleanUrl: parts[0] + (remainingQuery ? '?' + remainingQuery : ''),
    }
  }

  // 3. 检查 cookie
  if (cookies) {
    const cookieToken = cookies.split(';').map(c => c.trim()).find(c => c.startsWith('session='))?.split('=')[1]
    if (cookieToken) {
      return { token: cookieToken, cleanUrl: url }
    }
  }

  return { token: null, cleanUrl: url }
}

// 验证 token（同步 + 异步）
async function isValidToken(token: string): Promise<boolean> {
  if (!token) return false
  if (validateAccess(token)) return true
  return await validateSessionToken(token)
}

async function bootstrap() {
  try {
    // 1. 注册 CORS
    await app.register(cors, {
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })

    // 2. 注册 Swagger 文档
    await registerSwagger(app)

    // 3. 注册错误处理
    await registerErrorHandler(app)

    // 3.5 hash 前缀路由代理：/:hash/api/* -> 转发到 /api/*
    // 解决前端带 hash token 前缀的 API 请求
    app.register(async (proxyApp) => {
      proxyApp.all('/:hash/api/*', async (request: any, reply) => {
        const { hash } = request.params
        const subPath = (request.params as any)['*'] || ''
        // 验证 hash token（放行，认证已在全局处理）
        const fullUrl = `/api/${subPath}`
        // 手动转发到内部路由
        return proxyApp.inject({
          method: request.method,
          url: fullUrl,
          headers: request.headers,
          payload: request.body as any,
          query: request.query as any,
        }).then((res: any) => {
          reply.code(res.statusCode)
          reply.headers(res.headers)
          return reply.send(res.payload)
        })
      })
    })

    // 4. 注册 API 路由
    await app.register(healthRoutes)
    await app.register(authRoutes)
    await app.register(sessionRoutes)
    await app.register(projectRoutes)
    await app.register(taskRoutes)

    // 5. 静态文件服务 + 认证 + SPA 路由（兜底）
    app.get('*', async (request, reply) => {
      const url = request.url

      // 跳过 API 路由和文档（交给 setNotFoundHandler 处理）
      const pathOnly = url.split('?')[0]
      if (pathOnly.startsWith('/api/') || pathOnly.startsWith('/docs')) {
        return reply.callNotFound()
      }
      const method = request.method

      // 只处理 GET
      if (method !== 'GET') {
        return reply.status(405).send({ success: false, error: 'Method not allowed' })
      }

      // 解析 token 和 cleanUrl
      const { token, cleanUrl } = extractToken(url, request.headers.cookie)

      // 判断是否是静态资源请求（有扩展名）
      const pathPart = cleanUrl.split('?')[0]
      const hasExt = /\.[^\/]+$/.test(pathPart)

      if (hasExt) {
        // 静态文件请求，不需要认证
        const filePath = join(DIST_DIR, pathPart === '/' ? 'index.html' : pathPart)
        if (!existsSync(filePath)) {
          return reply.status(404).send({ success: false, error: 'Not found' })
        }
        const ext = extname(filePath)
        const mime = MIME_TYPES[ext] || 'application/octet-stream'
        const content = readFileSync(filePath)
        return reply.header('Content-Type', mime).send(content)
      }

      // 页面请求（HTML），需要认证
      if (!token) {
        return reply.header('Content-Type', 'text/html').status(200).send(LOGIN_HTML)
      }

      const valid = await isValidToken(token)
      if (!valid) {
        return reply.header('Content-Type', 'text/html').status(401).send(
          '<h1>401 Unauthorized</h1><p>Token 无效或已过期</p><a href="/">返回登录</a>'
        )
      }

      // 认证通过，设置 cookie，返回 index.html
      reply.header('Set-Cookie', `session=${token}; Path=/; Max-Age=86400; SameSite=Lax`)
      const indexPath = join(DIST_DIR, 'index.html')
      const content = readFileSync(indexPath)
      return reply.header('Content-Type', 'text/html').send(content)
    })

    // 6. 启动服务器
    await app.listen({ port: PORT, host: HOST })

    app.log.info(`✅ Harness Dashboard API v2.0.0 running at http://${HOST}:${PORT}`)
    app.log.info(`   📚 API Docs: http://${HOST}:${PORT}/docs`)
    app.log.info(`   💓 Health: http://${HOST}:${PORT}/health`)
    app.log.info(`   🔑 Access Hash: ${ACCESS_HASH.slice(0, 16)}...`)

    // 7. 初始化 Gateway 连接（非阻塞，失败不影响启动）
    initGateway(app).catch((err) => {
      app.log.error('[Gateway] Init failed: ' + err.message)
    })
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}

// 优雅关闭
process.on('SIGINT', async () => {
  app.log.info('Shutting down gracefully...')
  await closeGateway()
  await app.close()
  process.exit(0)
})

process.on('SIGTERM', async () => {
  app.log.info('Shutting down gracefully...')
  await closeGateway()
  await app.close()
  process.exit(0)
})

bootstrap()
