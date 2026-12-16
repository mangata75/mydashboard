/**
 * 工作台AI助手 - 主服务器入口
 *
 * 启动 Express 服务器，注册所有 API 路由和静态文件服务
 *
 * 启动方式：
 *   node server.js
 *
 * 环境变量配置：
 *   LLM_API_KEY    - LLM API密钥（OpenAI兼容）
 *   LLM_API_BASE   - LLM API地址（默认 https://api.openai.com/v1）
 *   LLM_MODEL      - 默认模型（默认 gpt-4o）
 *   PORT           - 监听端口（默认 3210）
 */

import express from 'express';
import cors from 'cors';
import { createHash, randomBytes } from 'crypto';
import { config } from './src/config/index.js';
import { getDB, closeDB } from './src/db/connection.js';
import { chatRouter, taskRouter, expertRouter, knowledgeRouter, systemRouter, workspaceRouter, pipelineRouter } from './src/api/routes.js';
import { bridgeRouter } from './src/api/bridge.js';
import { auditRouter, monitorRouter } from './src/api/monitor.js';
import { seedDefaultExperts } from './src/experts/expertManager.js';
import { startTtlCron } from './src/tasks/ttlCron.js';

const app = express();

// ========== 中间件 ==========
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 请求日志
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// ========== 访问认证（2026-09-08 仿 harness-dashboard，公网可访问）==========
const BASE_TOKEN = 'bd848430e1f22418496f10df625f478c752caec339a53c2d68edecea22ce8deb';
const ACCESS_SALT = 'workbench-ai-2026';
const ACCESS_HASH = createHash('sha256').update(BASE_TOKEN + ACCESS_SALT).digest('hex');
const SESSION_TOKENS = new Map();

function generateSessionToken() {
  const raw = randomBytes(32).toString('hex');
  const hash = createHash('sha256').update(raw + Date.now()).digest('hex');
  SESSION_TOKENS.set(hash, { createdAt: Date.now(), expiresAt: Date.now() + 86400000 });
  const now = Date.now();
  for (const [token, session] of SESSION_TOKENS) {
    if (session.expiresAt < now) SESSION_TOKENS.delete(token);
  }
  return hash;
}

function validateSessionToken(token) {
  const session = SESSION_TOKENS.get(token);
  if (!session) return false;
  if (Date.now() > session.expiresAt) { SESSION_TOKENS.delete(token); return false; }
  return true;
}

function validateAccess(auth) {
  if (!auth) return false;
  if (auth === ACCESS_HASH) return true;
  if (validateSessionToken(auth)) return true;
  return false;
}

// 登录页（与 dashboard 同款）
const LOGIN_PAGE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AI 工作台 - 登录</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #1a1a2e; color: white; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
    .login-box { background: #16213e; padding: 40px; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.3); max-width: 360px; }
    h1 { margin: 0 0 20px; font-size: 22px; }
    p { opacity: 0.7; font-size: 13px; margin: 0 0 8px; }
    input { width: 100%; padding: 12px; border: 1px solid #0f3460; border-radius: 6px; background: #0f3460; color: white; font-size: 14px; margin: 10px 0; box-sizing: border-box; }
    button { width: 100%; padding: 12px; border: none; border-radius: 6px; background: #e94560; color: white; font-size: 16px; cursor: pointer; margin-top: 10px; }
    button:hover { background: #ff6b6b; }
    .error { color: #ff6b6b; margin-top: 12px; font-size: 13px; }
  </style>
</head>
<body>
  <div class="login-box">
    <h1>🦞 AI 工作台</h1>
    <p>请输入访问 Token</p>
    <input type="password" id="token" placeholder="Access Token" autofocus>
    <button onclick="login()">登录</button>
    <div id="error" class="error"></div>
  </div>
  <script>
    async function login() {
      const token = document.getElementById('token').value.trim();
      const error = document.getElementById('error');
      if (!token) { error.textContent = '请输入 Token'; return; }
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token })
        });
        const data = await res.json();
        if (data.success) { window.location.href = '/' + data.sessionToken + '/'; }
        else { error.textContent = data.error || 'Token 无效'; }
      } catch (e) { error.textContent = '登录失败'; }
    }
  </script>
</body>
</html>`;

// 认证中间件：剥离 hash 前缀 + 校验（hash / query token / cookie）
app.use((req, res, next) => {
  const url = req.url;
  const hashMatch = url.match(/^\/([a-f0-9]{64})(\/[^\?]*)?/);
  let accessToken = null;
  if (hashMatch) {
    accessToken = hashMatch[1];
    const pathPart = hashMatch[2] || '/';
    const queryPart = url.includes('?') ? url.slice(url.indexOf('?')) : '';
    req.url = pathPart + queryPart;
  }
  if (!accessToken) {
    const qm = url.match(/[?&]token=([a-f0-9]+)/);
    if (qm) {
      accessToken = qm[1];
      const parts = url.split('?');
      const params = new URLSearchParams(parts[1] || '');
      params.delete('token');
      const remainingQuery = params.toString();
      req.url = parts[0] + (remainingQuery ? '?' + remainingQuery : '');
    }
  }
  if (!accessToken) {
    const cookies = req.headers.cookie?.split(';').map(c => c.trim()) || [];
    const ct = cookies.find(c => c.startsWith('session='))?.split('=')[1];
    if (ct) accessToken = ct;
  }

  // 内部桥接 API 放行（workbench-bridge 插件本机调用 /api/bridge/*，无 hash；2026-09-09 修复 401 静默降级）
  if (req.url.startsWith('/api/bridge')) {
    return next();
  }

  // 登录 API（放行）
  if (req.url === '/api/auth/login') {
    if (req.method === 'POST') {
      const { token } = req.body || {};
      if (validateAccess(token)) {
        const sessionToken = generateSessionToken();
        return res.json({ success: true, sessionToken });
      }
      return res.status(401).json({ success: false, error: 'Token 无效' });
    }
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  // 登录页（无 token 访问根）
  if (req.url === '/' && !accessToken) {
    return res.send(LOGIN_PAGE);
  }

  // 校验
  if (accessToken && !validateAccess(accessToken)) {
    return res.status(401).send('<h1>401 Unauthorized</h1><p>Token 无效或已过期</p><a href="/">返回登录</a>');
  }

  if (!accessToken) {
    if (req.url.startsWith('/api/')) return res.status(401).json({ error: 'unauthorized' });
    return res.redirect('/');
  }

  // 通过：设置会话 cookie
  res.setHeader('Set-Cookie', [`session=${accessToken}; Path=/; Max-Age=86400; SameSite=Lax`]);
  next();
});

// ========== API 路由 ==========
app.use('/api/chat', chatRouter);
app.use('/api/tasks', taskRouter);
app.use('/api/experts', expertRouter);
app.use('/api/knowledge', knowledgeRouter);
app.use('/api/system', systemRouter);
app.use('/api/workspace', workspaceRouter); // v2 P1：工作空间产物治理
app.use('/api/bridge', bridgeRouter); // v2 P2：workbench-bridge-plugin 内部 API
app.use('/api/pipelines', pipelineRouter); // v2 P3：流程式专家团（DAG 执行器）
app.use('/api/audit', auditRouter); // v2 P4：操作审计日志
app.use('/api/monitor', monitorRouter); // v2 P4：监控聚合视图

// 健康检查
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    uptime: process.uptime(),
  });
});

// ========== 静态文件服务 ==========
app.use(express.static(config.paths.public, {
  index: 'index.html',
  setHeaders: (res, path) => {
    if (path.endsWith('.js')) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    }
  },
}));

// SPA 回退：所有非 API 请求返回 index.html
app.get('*', (req, res, next) => {
  if (req.url.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  res.sendFile(config.paths.public + '/index.html');
});

// ========== 错误处理 ==========
app.use((err, req, res, next) => {
  console.error('[Server] 未处理错误:', err);
  res.status(500).json({ error: '服务器内部错误', message: err.message });
});

// ========== 启动服务 ==========
async function start() {
  // 初始化数据库
  const db = getDB();
  console.log('[DB] SQLite 数据库已连接:', config.db.path);

  // 创建预置专家
  const seeded = seedDefaultExperts();
  if (seeded.length > 0) {
    console.log(`[Experts] 已创建 ${seeded.length} 个预置专家`);
  }

  // v2 P1：启动 TTL 清理 cron（1h 一次，WORKBENCH_TTL_CRON=off 可关）
  startTtlCron();

  // 启动服务器
  const server = app.listen(config.port, config.host, () => {
    console.log('\n========================================');
    console.log('  工作台AI助手 已启动');
    console.log('========================================');
    console.log(`  地址: http://${config.host}:${config.port}`);
    console.log(`  LLM: ${config.llm.model} (${config.llm.apiBase})`);
    console.log(`  API Key: ${config.llm.apiKey ? '已配置' : '未配置（模拟模式）'}`);
    console.log(`  专家路由: ${config.gateway.enableExpertRouting ? '启用' : '禁用'}`);
    console.log(`  知识库检索: ${config.gateway.enableKnowledgeRetrieval ? '启用' : '禁用'}`);
    console.log(`  记忆注入: ${config.gateway.enableMemoryInjection ? '启用' : '禁用'}`);
    console.log('========================================\n');
  });

  // 优雅退出
  process.on('SIGTERM', () => {
    console.log('[Server] 收到 SIGTERM，正在关闭...');
    server.close(() => {
      closeDB();
      console.log('[Server] 已关闭');
      process.exit(0);
    });
  });

  process.on('SIGINT', () => {
    console.log('\n[Server] 收到 SIGINT，正在关闭...');
    server.close(() => {
      closeDB();
      console.log('[Server] 已关闭');
      process.exit(0);
    });
  });
}

start().catch(err => {
  console.error('[Server] 启动失败:', err);
  process.exit(1);
});
