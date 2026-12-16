/**
 * Harness Dashboard 生产服务器
 * 通过 Gateway WebSocket 客户端发送消息
 * 
 * 功能：
 * - HTTP API (会话列表、消息历史、发送消息)
 * - WebSocket Server (实时消息推送)
 * - Gateway 事件监听 (chat 事件转发)
 */

import { createServer } from 'http'
import { readFileSync, existsSync, readdirSync, statSync, stat, openSync, readSync, closeSync, mkdirSync, renameSync, writeFileSync } from 'fs'
import { join, extname, resolve, relative } from 'path'
import { execSync, spawn } from 'child_process'
import GatewayClient from './src/gateway/client.mjs'
import { createMessageCache } from './src/server/messageCache.mjs'
import { createWebSocketServer } from './src/server/websocket.mjs'
import { createGatewayEventHandler } from './src/server/gatewayEventHandler.mjs'
import { getAllWorkspaces, getWorkspaceById, createWorkspace, renameWorkspace, deleteWorkspace } from './src/server/workspaceStore.mjs'
import { fetchSkills, resolveSkillsByKeys, buildInjectedMessage, MAX_SKILLS_PER_SEND } from './src/server/skillsService.mjs'
import { listWorkflows, runWorkflowByName, getRunHistory, getRunDetail } from './src/server/workflowRunner.mjs'
import { listPlugins, setPluginEnabled } from './src/server/pluginStore.mjs'
import { syncPetAi } from './src/server/petAiConfig.mjs'

const PORT = Number(process.env.PORT || 51015) // 端口可被环境变量覆盖（51015=dsh 父页，51017=dashboard 子页）
const DIST_DIR = '/root/projects/harness-dashboard/dist'
const GATEWAY_URL = 'ws://127.0.0.1:12825'

// ============== 桌宠（dsh-pet）托管 ==============
const PET_STANDALONE = '/root/apps/dsh-pet/node_modules/.bin/dsh-pet-standalone'
const PET_SERVICE_URL = 'http://127.0.0.1:3100'
const PET_CONFIG_FILE = join('/root/projects/harness-dashboard', 'data', 'pet-config.json')
const PET_LOG_FILE = join('/root/projects/harness-dashboard', 'data', 'pet.log')
let petProc = null

function readPetConfig() {
  try {
    if (!existsSync(PET_CONFIG_FILE)) return { enabled: false, corner: 'bottom-right', size: 462 }
    return { enabled: false, corner: 'bottom-right', size: 462, ...JSON.parse(readFileSync(PET_CONFIG_FILE, 'utf-8')) }
  } catch { return { enabled: false, corner: 'bottom-right', size: 462 } }
}

function writePetConfig(cfg) {
  mkdirSync(join('/root/projects/harness-dashboard', 'data'), { recursive: true })
  writeFileSync(PET_CONFIG_FILE, JSON.stringify(cfg, null, 2))
}

async function petServiceAlive() {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 800)
    const r = await fetch(`${PET_SERVICE_URL}/dsh-pet-7340/state`, { signal: ctl.signal }).finally(() => clearTimeout(t))
    return r.ok
  } catch { return false }
}

async function ensurePetService() {
  if (await petServiceAlive()) return true
  if (!existsSync(PET_STANDALONE)) { console.warn('[pet] standalone 未安装:', PET_STANDALONE); return false }
  try {
    // 拉起前按 agent 配置同步对话用的 AI 通道（探测可用者，写插件配置）
    const ai = await syncPetAi()
    console.log('[pet] AI 通道:', ai.ok ? `${ai.provider}/${ai.model} ✅` : `无可用（已写 ${ai.provider}/${ai.model}，等配额恢复）`)
    mkdirSync(join('/root/projects/harness-dashboard', 'data'), { recursive: true })
    const fd = openSync(PET_LOG_FILE, 'a')
    petProc = spawn(PET_STANDALONE, ['--port', '3100'], {
      detached: true, stdio: ['ignore', fd, fd], env: { ...process.env },
    })
    petProc.unref()
    console.log('[pet] standalone 已拉起 pid=' + petProc.pid)
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 500))
      if (await petServiceAlive()) { console.log('[pet] 服务就绪'); return true }
    }
    console.warn('[pet] 服务启动超时，日志见 data/pet.log')
    return false
  } catch (e) {
    console.warn('[pet] 启动失败:', e?.message || e)
    return false
  }
}

// ============== 访问认证 ==============
import { createHash, randomBytes } from 'crypto'

// 基础 token（与 Gateway 共享）
const BASE_TOKEN = '1c3d49c2c676d8fbc81c7a82c8f7f441129c4e92c55ff032'

// 生成访问 hash（token + salt）
const ACCESS_SALT = 'harness-dashboard-2026'
const ACCESS_HASH = createHash('sha256').update(BASE_TOKEN + ACCESS_SALT).digest('hex')

// Session token（动态生成，有效期 24h）
// 2026-10-26：持久化到磁盘。原先纯内存 → 任何一次重启都会让用户保存的 URL 立刻 401
//（就是「dashboard 登录不上」的直接成因）。现在重启后旧 token 继续有效，直至自然过期。
const SESSION_TOKENS = new Map()
const SESSION_TOKENS_FILE = join('/root/projects/harness-dashboard', 'data', 'session-tokens.json')

// ============== 统一鉴权（dsh 父页） ==============
// iframe /wb/ 场景：浏览器地址是 51015（dsh），dashboard 在子帧里，
// 同一个 host 下浏览器会把 dsh 的会话 cookie（dsh-auth-*）带给 dashboard。
// 这里拿它去 dsh 做一次 introspection，通过即视为已登录 —— 用户只需登录一次。
const DSH_AUTH_CACHE = new Map() // cookie -> { ok, expiresAt }
// 经公网入口校验：dsh 的 cookie payload 里写的是 authority=124.223.47.157:51015，
// 直接打 127.0.0.1:7341 会因 authority 不匹配被拒。
const DSH_AUTH_URL = process.env.DSH_AUTH_URL || 'http://124.223.47.157:51015/'
const DSH_AUTH_TTL_MS = 60_000

async function verifyDshSession(cookieHeader) {
  const now = Date.now()
  const hit = DSH_AUTH_CACHE.get(cookieHeader)
  if (hit && hit.expiresAt > now) return hit.ok
  let ok = false
  try {
    const r = await fetch(DSH_AUTH_URL, {
      headers: { cookie: cookieHeader },
      redirect: 'manual',
    })
    ok = r.status === 200 || r.status === 303
  } catch (e) {
    ok = false
  }
  DSH_AUTH_CACHE.set(cookieHeader, { ok, expiresAt: now + DSH_AUTH_TTL_MS })
  return ok
}

function loadSessionTokens() {
  try {
    if (!existsSync(SESSION_TOKENS_FILE)) return
    const data = JSON.parse(readFileSync(SESSION_TOKENS_FILE, 'utf-8')) || {}
    const now = Date.now()
    for (const [token, s] of Object.entries(data)) {
      if (s && typeof s.expiresAt === 'number' && s.expiresAt > now) SESSION_TOKENS.set(token, s)
    }
    console.log(`[Auth] Restored ${SESSION_TOKENS.size} session token(s) from disk`)
  } catch (e) {
    console.error('[Auth] load session tokens failed:', e.message)
  }
}

function persistSessionTokens() {
  try {
    mkdirSync(join('/root/projects/harness-dashboard', 'data'), { recursive: true })
    writeFileSync(SESSION_TOKENS_FILE, JSON.stringify(Object.fromEntries(SESSION_TOKENS), null, 2))
  } catch (e) {
    console.error('[Auth] persist session tokens failed:', e.message)
  }
}

loadSessionTokens()

function generateSessionToken() {
  const raw = randomBytes(32).toString('hex')
  const hash = createHash('sha256').update(raw + Date.now()).digest('hex')
  SESSION_TOKENS.set(hash, { createdAt: Date.now(), expiresAt: Date.now() + 86400000 })
  
  // 定期清理过期 token
  const now = Date.now()
  for (const [token, session] of SESSION_TOKENS) {
    if (session.expiresAt < now) {
      SESSION_TOKENS.delete(token)
    }
  }
  persistSessionTokens()
  
  return hash
}

// 注册外部生成的 session token
function registerSessionToken(hash) {
  SESSION_TOKENS.set(hash, { createdAt: Date.now(), expiresAt: Date.now() + 86400000 })
  persistSessionTokens()
  return hash
}

function validateSessionToken(token) {
  const session = SESSION_TOKENS.get(token)
  if (!session) return false
  if (Date.now() > session.expiresAt) {
    SESSION_TOKENS.delete(token)
    return false
  }
  return true
}

function validateAccess(auth) {
  if (!auth) return false
  // 验证 hash token
  if (auth === ACCESS_HASH) return true
  // 验证 session token
  if (validateSessionToken(auth)) return true
  return false
}

// MIME types
const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

// ============== Workspace 历史消息加载 ==============

// 缓存：sessionKey -> [reset 文件路径列表]，避免重复扫描
const workspaceResetCache = new Map()
// 策略2兜底结果缓存（2026-11-28）：fileName -> sessionKey|null。
// 每个 .reset 文件的 sessionKey 是固定属性，多个链 key 扫描时只需做一次 64KB 兜底读，
// 避免 3 个 chainKeys 各对 ~81 个未匹配文件重复读（合计 93MB → ~5.5MB 一次）。
const resetKeyCache = new Map()
let resetCacheBuiltAt = 0

/**
 * ============== .reset 文件 → sessionKey 精确关联 ==============
 *
 * 背景：Gateway 每次 compaction 会把旧 transcript 重命名为
 * `<oldSessionId>.jsonl.reset.<timestamp>`，新会话从 0 开始。
 * 要把 .reset 历史消息准确拼回对应 workspace，必须可靠地知道
 * 每个 .reset 文件属于哪个 sessionKey。
 *
 * 旧实现只在前 50 行里找 `"sessionKey":"..."`（依赖 model 恰好调用了
 * session_status 等工具），非常不可靠：空间A-改/测试 的历史完全丢失，
 * test-A 只匹配到旧 .reset 丢了一段。
 *
 * 现方案（事件驱动为主 + 时间戳补孤儿，无持久化文件）：
 *  1) 主：服务器订阅 workspace 会话，Gateway 的 `sessions.changed` 事件
 *     每次会话变化都会带 sessionKey + sessionId（已实测）。在内存维护
 *     sessionIdChains: Map<sessionKey, [旧→新 sessionId]>；
 *     同一 sessionKey 的 sessionId 变化 → 旧的被归档 → 其 .reset 归本 sessionKey。
 *  2) 补孤儿：启动时 / forceRefresh 时用时间戳 walk 从磁盘重建完整链条
 *     （新会话 startedAt ≈ 前一个 .reset 创建时间戳），覆盖停机期间错过的 compaction。
 * 不依赖 transcript 内容、不做全文匹配（主会话 transcript 会提到各种 key，易误归）。
 */
const SESSIONS_DIR = '/root/.openclaw/agents/main/sessions'

// 内存：sessionKey -> [sessionId(旧→新)]
const sessionIdChains = new Map()

/** 从 transcript 首行（session 条目）读取 session.id（UUID） */
function getSessionIdFromTranscript(filePath) {
  try {
    const fd = openSync(filePath, 'r')
    const buf = Buffer.alloc(4096)
    const { bytesRead } = readSync(fd, buf, 0, 4096, 0)
    closeSync(fd)
    const firstLine = buf.toString('utf-8', 0, bytesRead).split('\n')[0]
    const m = firstLine.match(/"id"\s*:\s*"([^"]+)"/)
    return m ? m[1] : null
  } catch {
    return null
  }
}

/** 从 transcript 首行（session 条目）读取会话创建时间（epoch ms） */
function getSessionStartTs(filePath) {
  try {
    const fd = openSync(filePath, 'r')
    const buf = Buffer.alloc(4096)
    const { bytesRead } = readSync(fd, buf, 0, 4096, 0)
    closeSync(fd)
    const firstLine = buf.toString('utf-8', 0, bytesRead).split('\n')[0]
    const m = firstLine.match(/"timestamp"\s*:\s*"([^"]+)"/)
    return m ? new Date(m[1]).getTime() : null
  } catch {
    return null
  }
}

/** 解析 .reset 文件名时间戳：`<id>.jsonl.reset.<YYYY-MM-DDTHH-MM-SS.mmmZ>` → epoch ms */
function parseResetTimestamp(fileName) {
  const m = fileName.match(/\.reset\.(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2}(?:\.\d+)?Z)/)
  if (!m) return null
  const t = Date.parse(`${m[1]}:${m[2]}:${m[3]}`)
  return Number.isNaN(t) ? null : t
}

/** 从 transcript 文件的前 N 行中提取 sessionKey（兜底逻辑） */
function extractSessionKeyFromTranscript(filePath) {
  try {
    // 2026-11-28：只读文件头部 64KB（原 readFileSync 全量读——86 个 .reset 合计 93MB，
    // 是 workbench 历史加载冷启动慢的主因）。sessionKey 元数据只出现在开头 30-50 行，64KB 足够覆盖。
    const fd = openSync(filePath, 'r')
    const buf = Buffer.alloc(65536)
    const { bytesRead } = readSync(fd, buf, 0, 65536, 0)
    closeSync(fd)
    const lines = buf.toString('utf-8', 0, bytesRead).split('\n')
    // 只检查前 30 行（session 元数据在开头）
    for (let i = 0; i < Math.min(lines.length, 30); i++) {
      const line = lines[i]
      if (!line) continue
      try {
        const entry = JSON.parse(line)
        // 检查 custom 类型条目中的 sessionKey
        if (entry.type === 'custom' && entry.data?.sessionKey) {
          return entry.data.sessionKey
        }
        // 也检查 systemPromptReport
        if (entry.type === 'custom' && entry.customType === 'model-snapshot' && entry.data?.sessionKey) {
          return entry.data.sessionKey
        }
      } catch {}
    }
    // 如果前 30 行没找到，用 grep 在前 50 行搜索 sessionKey 字段
    for (let i = 0; i < Math.min(lines.length, 50); i++) {
      const match = lines[i]?.match(/"sessionKey"\s*:\s*"([^"]+)"/)
      if (match) return match[1]
    }
    return null
  } catch {
    return null
  }
}

/** 在未使用的 reset 里找「创建时间最接近 anchorTs」的那个（窗口 maxDelta ms） */
function findClosestReset(resets, used, anchorTs, maxDelta) {
  let best = null
  let bestDelta = maxDelta
  for (const r of resets) {
    if (used.has(r.fileName)) continue
    if (r.ts == null) continue
    const delta = Math.abs(r.ts - anchorTs)
    if (delta < bestDelta) {
      bestDelta = delta
      best = r
    }
  }
  return best
}

/** 读取所有 .reset 文件的基础信息 */
function readResetInfos() {
  let resetFiles = []
  try {
    resetFiles = readdirSync(SESSIONS_DIR).filter(f => f.includes('.reset.'))
  } catch (e) {
    console.error('[Workspace] Error scanning reset files:', e.message)
    return []
  }
  return resetFiles.map(fileName => {
    const filePath = join(SESSIONS_DIR, fileName)
    return {
      fileName,
      filePath,
      ts: parseResetTimestamp(fileName),
      sessionId: getSessionIdFromTranscript(filePath),
      startTs: getSessionStartTs(filePath),
    }
  }).filter(r => r.sessionId)
}

/** 用时间戳 walk 还原某个 sessionKey 的完整 compaction chain（旧→新，含当前） */
function buildChainForSession(sessionKey, sessionsData, resets, used) {
  const info = sessionsData[sessionKey]
  const currentId = info?.sessionId
  if (!currentId) return null

  let chain = [currentId]
  // 锚点必须是「会话创建时间」：用 transcript 首行时间（稳定），
  // 不能用 sessions.json 的 startedAt —— 它每次消息都会更新，不是创建时间
  let anchorTs = getSessionStartTs(join(SESSIONS_DIR, currentId + '.jsonl')) || info.startedAt || null

  let guard = 0
  while (anchorTs && guard < 20) {
    const match = findClosestReset(resets, used, anchorTs, 120000)
    if (!match) break
    used.add(match.fileName)
    chain.unshift(match.sessionId)
    anchorTs = match.startTs
    guard++
  }
  return chain
}

/** 从磁盘重建所有 sessionKey 的 chain（启动时调用，覆盖停机期间的孤儿） */
function rebuildSessionIdChains() {
  const sessionsData = readSessionsMap()
  const resets = readResetInfos()
  const used = new Set()
  const chains = new Map()

  for (const sessionKey of Object.keys(sessionsData)) {
    const chain = buildChainForSession(sessionKey, sessionsData, resets, used)
    if (chain) chains.set(sessionKey, chain)
  }

  sessionIdChains.clear()
  for (const [k, v] of chains) sessionIdChains.set(k, v)
  console.log(`[Workspace] Rebuilt ${sessionIdChains.size} session chains (${resets.length} reset files)`)
}

/** 确保某个 sessionKey 的 chain 存在；force 时从磁盘全量重建 */
function ensureChainForSession(sessionKey, force = false) {
  if (force) {
    rebuildSessionIdChains()
    return sessionIdChains.get(sessionKey) || []
  }
  if (sessionIdChains.has(sessionKey)) {
    return sessionIdChains.get(sessionKey)
  }
  // 懒补建：只对这一个 key 从磁盘还原（把已被其他 key 占用的 reset 排除）
  const sessionsData = readSessionsMap()
  const resets = readResetInfos()
  const used = new Set()
  for (const [k, chain] of sessionIdChains) {
    if (k === sessionKey) continue
    for (const sid of chain.slice(0, -1)) {
      const f = resets.find(r => r.sessionId === sid)
      if (f) used.add(f.fileName)
    }
  }
  const chain = buildChainForSession(sessionKey, sessionsData, resets, used)
  if (chain) sessionIdChains.set(sessionKey, chain)
  return sessionIdChains.get(sessionKey) || []
}

/**
 * 处理 sessions.changed 事件：记录 sessionId；同一 sessionKey 的 sessionId
 * 发生变化 → 说明旧的已被 compaction 归档，其 .reset 归本 sessionKey。
 */
function handleSessionsChanged(payload) {
  const sessionKey = payload?.sessionKey
  const sessionId = payload?.session?.sessionId
  if (!sessionKey || !sessionId) return

  const chain = sessionIdChains.get(sessionKey) || []
  if (chain[chain.length - 1] !== sessionId) {
    sessionIdChains.set(sessionKey, [...chain.filter(id => id !== sessionId), sessionId])
    // 该 key 的 chain 变了，清掉历史缓存让其下次重扫
    workspaceResetCache.delete(sessionKey)
  }
}

/**
 * 扫描 .reset 文件，找出属于指定 sessionKey 的文件
 * 匹配策略：compaction chain（sessionIdChains）优先，头部元数据兜底
 */
function findResetFilesForSession(sessionKey, forceRefresh = false) {
  const now = Date.now()
  // 缓存 5 分钟内的扫描结果
  if (now - resetCacheBuiltAt > 5 * 60 * 1000) {
    workspaceResetCache.clear()
    resetKeyCache.clear()
    resetCacheBuiltAt = now
  }

  // 方案C：forceRefresh 时跳过缓存，强制重扫（用于 compaction 后历史疑似丢失的兜底）
  if (!forceRefresh && workspaceResetCache.has(sessionKey)) {
    return workspaceResetCache.get(sessionKey)
  }

  // 确保该 sessionKey 的 chain 存在（事件驱动 + 磁盘补建）
  const chain = ensureChainForSession(sessionKey, forceRefresh)
  const knownIds = new Set(chain)

  try {
    const allFiles = readdirSync(SESSIONS_DIR).filter(f => f.includes('.reset.'))
    const matchedFiles = []

    for (const fileName of allFiles) {
      const filePath = join(SESSIONS_DIR, fileName)
      const sid = getSessionIdFromTranscript(filePath)

      // 策略1：reset 的 line0 session.id 属于该 sessionKey 的 compaction chain
      if (sid && knownIds.has(sid)) {
        matchedFiles.push(filePath)
        continue
      }

      // 策略2：原头部元数据匹配（兜底）——结果按 fileName 缓存，跨链 key 复用
      let fileKey = resetKeyCache.has(fileName) ? resetKeyCache.get(fileName) : null
      if (fileKey === null && !resetKeyCache.has(fileName)) {
        fileKey = extractSessionKeyFromTranscript(filePath)
        resetKeyCache.set(fileName, fileKey)
      }
      if (fileKey === sessionKey) {
        matchedFiles.push(filePath)
      }
    }

    // 按文件名中的时间戳排序（旧的在前）
    matchedFiles.sort()
    workspaceResetCache.set(sessionKey, matchedFiles)
    console.log(`[Workspace] Found ${matchedFiles.length} reset files for ${sessionKey}${forceRefresh ? ' (forced refresh)' : ''}`)
    return matchedFiles
  } catch (e) {
    workspaceResetCache.set(sessionKey, [])
    return []
  }
}
/**
 * 加载 workspace 的全部历史消息（从 .reset 文件中）
 * Gateway 每次 compaction 会把旧 transcript 重命名为 .reset 文件，
 * 这里按时间戳顺序合并所有 .reset 文件 + 当前 transcript，
 * 确保工作空间的完整对话历史始终可见。
 */
function loadWorkspaceHistory(sessionKey, forceRefresh = false) {
  const resetFiles = findResetFilesForSession(sessionKey, forceRefresh)
  const allMessages = []
  
  for (const filePath of resetFiles) {
    try {
      const messages = readTranscript(filePath)
      allMessages.push(...messages)
    } catch (e) {
      console.error(`[Workspace] Error reading reset file ${filePath}:`, e.message)
    }
  }
  
  // 按时间戳排序（旧的在前），与当前 transcript 拼接时保持正确顺序
  allMessages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
  
  if (allMessages.length > 0) {
    console.log(`[Workspace] Loaded ${allMessages.length} history messages from ${resetFiles.length} reset files`)
  }
  
  return allMessages
}

// ============== workbench 历史聚合：倒序累积尾部窗口 + 短缓存（2026-11-28） ==============
// 背景：旧实现每次请求都全量读所有链文件 + 全量 sort/dedup，最后只取 slice(-100)——
// 算了全部历史只为尾部 100 条。冷启动还有 86 个 .reset 的 93MB 全量兜底读。
// 新实现：只处理「连续尾部 ≥200 条有效消息」的窗口。因为池是连续尾部序列，
// 任何会同时显示在最后 100 条里的重复对，其配对与中间判定消息必然都在池内 →
// 去重/回合折叠判定上下文完整，结果与全量处理对「最后 100 条」逐条一致、零重复。

// 聚合结果缓存：sessionKey -> { at, fp, messages }，指纹 = 相关文件 (size, mtimeMs)
const aggregateCache = new Map()
const AGG_CACHE_TTL_MS = 30 * 1000

/** 计算某个 workbench 链的聚合指纹（当前 transcript + .reset 文件的 size/mtime） */
function computeAggregateFingerprint(chainKeys) {
  const sessionsData = readSessionsMap()
  const files = []
  for (const k of chainKeys) {
    const info = sessionsData[k]
    if (info?.sessionId) files.push(`/root/.openclaw/agents/main/sessions/${info.sessionId}.jsonl`)
    try { files.push(...findResetFilesForSession(k)) } catch {}
  }
  const parts = []
  for (const f of files) {
    try { const st = statSync(f); parts.push(`${f}:${st.size}:${st.mtimeMs}`) } catch {}
  }
  return parts.join('|')
}

/**
 * 倒序累积尾部窗口：从最新文件（当前 transcript）开始往前处理 .reset，
 * 每个文件只读尾部 tailLines 行，累积有效消息直到 need 条即停止。
 * 返回 { pool, exhausted }——pool 按文件顺序混入（后续统一排序），
 * exhausted=false 表示没凑够 need（可能文件链不全，触发兜底）。
 */
function loadWorkspaceHistoryTail(sessionKey, need = 200, tailLines = 800) {
  const resetFiles = findResetFilesForSession(sessionKey) // 旧→新
  const sessionsData = readSessionsMap()
  const info = sessionsData[sessionKey]
  const pool = []
  // 最新优先：当前 transcript → 最新 .reset → … → 最旧
  const ordered = []
  if (info?.sessionId) {
    const tp = `/root/.openclaw/agents/main/sessions/${info.sessionId}.jsonl`
    if (existsSync(tp)) ordered.push(tp)
  }
  for (let i = resetFiles.length - 1; i >= 0; i--) ordered.push(resetFiles[i])
  for (const fp of ordered) {
    if (pool.length >= need) break
    try {
      const msgs = readTranscript(fp, { tailLines })
      pool.push(...msgs)
    } catch (e) {
      console.error(`[Workspace] tail read error ${fp}:`, e.message)
    }
  }
  return { pool, exhausted: pool.length >= need }
}

// ============== WebSocket Server & Message Cache ==============

let messageCache = null
let wsServer = null

// 注意：之前的 .reset 文件扫描逻辑已移除，因为它会混入其他 session 的消息
// Dashboard 历史消息现在只从当前 transcript 文件读取

// ============== Gateway WebSocket 客户端 ==============

let gatewayClient = null
let reconnectInFlight = false // 防并发重连

// 专家编排去重（2026-09-08）：同空间 + 同专家包 + 同需求短窗口内只编排一次，
// 根治 dashboard 连发相同任务 → 重复 spawn / 重复收尾（同一需求多个 taskId 各自收尾）
const recentOrchestrations = new Map() // key: `${space}|${pack}|${msg前100字}` -> { taskId, runId, ts }
const ORCH_DEDUP_WINDOW_MS = 3 * 60 * 1000

// Gateway token（从配置文件读取）
const GATEWAY_TOKEN = '1c3d49c2c676d8fbc81c7a82c8f7f441129c4e92c55ff032'

async function initGatewayClient() {
  // 初始化消息缓存
  messageCache = createMessageCache()
  console.log('[Cache] Message cache initialized')

  // 初始化 WebSocket 服务器
  // 用 validateAccess（接受 ACCESS_HASH 和 session token），修复 WS 1008 关闭问题
  wsServer = createWebSocketServer(server, validateAccess)
  console.log('[WebSocket] Server initialized on /ws')

  // 初始化 Gateway 事件处理器
  const gatewayEventHandler = createGatewayEventHandler(messageCache, wsServer)

  // 首次连接
  await connectGateway(gatewayEventHandler)

  // 自动重连（根修 2026-09-01）：原实现初始 connect() 失败后 gatewayClient=null 永久失去引用，
  // 且无健康检查 → 一旦初始连接失败即永久 disconnected。现每 30s 检查，断开则重建连接。
  setInterval(() => {
    const state = gatewayClient?.getState?.() === 'connected' ? 'connected' : 'disconnected'
    if (state !== 'connected') {
      console.log('[Gateway] Disconnected, attempting auto-reconnect...')
      connectGateway(gatewayEventHandler)
    }
  }, 30000)
}

/**
 * 创建 Gateway 客户端 + 接线事件处理器 + 连接 + 订阅。
 * 供首次连接与自动重连复用；防并发由 reconnectInFlight 保证。
 */
async function connectGateway(gatewayEventHandler) {
  if (reconnectInFlight) return
  reconnectInFlight = true
  try {
    // 若残留旧客户端，先关闭再重建，避免状态错乱
    if (gatewayClient) {
      try { gatewayClient.close() } catch { /* ignore */ }
      gatewayClient = null
    }
    gatewayClient = new GatewayClient({
      url: GATEWAY_URL,
      role: 'operator',
      scopes: ['operator.admin', 'operator.read', 'operator.write', 'operator.approvals', 'operator.pairing'],
      token: GATEWAY_TOKEN,
      reconnect: true,
      timeout: 10000,
    })

    // 注册 chat 事件处理器
    gatewayClient.setChatEventHandler((event) => {
      gatewayEventHandler.handleChatEvent(event)
    })

    // 注册 sessions.changed 事件处理器（事件驱动维护 sessionId 链条，关联 .reset 历史）
    gatewayClient.setSessionsChangedHandler(handleSessionsChanged)

    await gatewayClient.connect()
    console.log('[Gateway] Client initialized and connected')

    // 启动时从磁盘重建 sessionId 链条（覆盖停机期间错过的 compaction 孤儿）
    rebuildSessionIdChains()

    // 订阅 Dashboard 专用会话
    const dashboardSessionKey = 'agent:main:dashboard'
    await gatewayClient.subscribe([dashboardSessionKey])
    console.log('[Gateway] Subscribed to Dashboard session:', dashboardSessionKey)

    // 订阅所有已有工作空间的会话
    const workspaces = getAllWorkspaces()
    if (workspaces.length > 0) {
      const wsSessionKeys = workspaces.map(w => w.sessionKey)
      await gatewayClient.subscribe(wsSessionKeys)
      console.log('[Gateway] Subscribed to workspace sessions:', wsSessionKeys.length)
    }
  } catch (error) {
    console.error('[Gateway] Connection failed:', error.message)
    gatewayClient = null
  } finally {
    reconnectInFlight = false
  }
}

// ============== API ==============

function extractTaskName(content) {
  if (!content) return null
  
  const text = typeof content === 'string' ? content : content[0]?.text || ''
  
  const cronMatch = text.match(/\[cron:[\w-]+\s+(.+?)\]/)
  if (cronMatch) return cronMatch[1]
  
  const subagentMatch = text.match(/\[Subagent Task\]:\s*(.+?)(?:\n|$)/)
  if (subagentMatch) {
    let task = subagentMatch[1].trim()
    if (task.includes('# Planner')) return '📋 规划任务'
    if (task.includes('# Analysis')) return '📊 分析任务'
    if (task.includes('# Code')) return '💻 编码任务'
    if (task.includes('# Test')) return '🧪 测试任务'
    return task.slice(0, 30) + (task.length > 30 ? '...' : '')
  }
  
  if (text.includes('HEARTBEAT.md') || text.includes('HEARTBEAT_OK')) return '💓 心跳检查'
  if (text.includes('GitHub 热门项目') || text.includes('GitHub Trending')) return '🐙 GitHub 热门项目'
  if (text.includes('新闻简报') || text.includes('News Brief')) return '📰 新闻简报'
  if (text.includes('性格分析') || text.includes('personality')) return '🧑‍🏫 性格分析'
  
  return null
}

/**
 * 从用户消息内容中提取实际用户文本
 * Gateway 会在用户消息外层包装 metadata，如：
 * "Sender (untrusted metadata):\n```json\n{...}\n```\n\n[Wed 2026-08-05 10:16 GMT+8] 实际消息"
 */
function extractUserText(content) {
  if (typeof content === 'string') {
    // 提取 [日期 时间] 后面的实际内容
    const match = content.match(/\[.+?\]\s*([\s\S]+)$/)
    return match ? match[1].trim() : content.trim()
  }
  if (Array.isArray(content)) {
    return content.map(block => {
      if (block.type === 'text') {
        const text = block.text || ''
        // 提取 [日期 时间] 后面的实际内容
        const match = text.match(/\[.+?\]\s*([\s\S]+)$/)
        return { type: 'text', text: match ? match[1].trim() : text.trim() }
      }
      return block
    })
  }
  return content
}

/**
 * 过滤 assistant 消息内容 - 保留 text / thinking / toolCall，过滤掉 toolResult 等
 * toolCall 需要在前端展示为工具调用卡片（G6），所以不再丢弃
 */
function filterAssistantContent(content) {
  if (!Array.isArray(content)) return content
  return content.filter(block => block.type === 'text' || block.type === 'thinking' || block.type === 'toolCall')
}

// ============== 回合重放（compaction / failover）识别 ==============
// 2026-10-27 实测两例（session a2fc7d8d…）：
//  ① 17:59:41 type=compaction 边界后，网关把最后一个用户回合原样重写并重跑
//  ② 18:00:53 rate_limit → failover 到 deepseek-flash，同一回合再次重跑
// 两者都会让「同一条用户消息出现两次 + AI 答两遍」。
// 判据：相邻两条 user 文本（去空白尾段 60 字）相同，且中间没有任何实质 assistant 文本
//（< 40 字，或存在 compaction 边界）→ 判定为重放。
// 处理：丢弃后一条重放 user；把中间未完成的 assistant 片段标记 superseded，前端折叠展示。
function messageText(msg) {
  const c = msg && msg.content
  if (typeof c === 'string') return c
  if (Array.isArray(c)) return c.filter(b => b && b.type === 'text').map(b => b.text || '').join('\n')
  return ''
}

function normTail(text, n = 60) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(-n)
}

function detectTurnReplays(entries) {
  const dropUser = new Set()
  const superseded = new Set()
  const userIdx = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (e && e.type === 'message' && e.message && e.message.role === 'user') userIdx.push(i)
  }
  for (let k = 1; k < userIdx.length; k++) {
    const prev = userIdx[k - 1]
    const cur = userIdx[k]
    const a = normTail(messageText(entries[prev].message))
    const b = normTail(messageText(entries[cur].message))
    if (!a || a !== b) continue

    let assistantTextLen = 0
    let hasCompaction = false
    for (let j = prev + 1; j < cur; j++) {
      const e = entries[j]
      if (!e) continue
      if (e.type === 'compaction') hasCompaction = true
      if (e.type === 'message' && e.message && e.message.role === 'assistant') {
        assistantTextLen += messageText(e.message).replace(/\s+/g, '').length
      }
    }
    // 上一轮真的答出了实质内容 → 用户主动重发，不动
    if (!hasCompaction && assistantTextLen >= 40) continue

    dropUser.add(cur)
    for (let j = prev + 1; j < cur; j++) {
      const e = entries[j]
      if (e && e.type === 'message' && e.message && (e.message.role === 'assistant' || e.message.role === 'toolResult')) {
        superseded.add(j)
      }
    }
    console.log(`[Transcript] 回合重放已折叠: user#${prev}→#${cur} assistantTextLen=${assistantTextLen} compaction=${hasCompaction}`)
  }
  return { dropUser, superseded }
}

// 聚合层折叠：在已排序的扁平消息数组上识别「回合重放」
// 只折叠「期间 assistant 完全没有文本输出」的情况（压缩/failover 打断），
// 且要求重复出现在 15 分钟内，避免误伤用户主动重发的正常短回复回合。
function collapseTurnReplays(messages) {
  const REPLAY_WINDOW_MS = 15 * 60 * 1000
  const out = []
  let lastUserTail = null
  let lastUserTs = 0
  let segTextLen = 0
  let pendingIdx = []
  let collapsed = 0

  for (const m of messages) {
    if (m.role === 'user') {
      const tail = normTail(messageText(m))
      const ts = m.timestamp || 0
      const isReplay =
        !!tail &&
        tail === lastUserTail &&
        segTextLen === 0 &&
        ts - lastUserTs <= REPLAY_WINDOW_MS &&
        pendingIdx.length > 0
      if (isReplay) {
        for (const i of pendingIdx) out[i].superseded = true
        collapsed++
        continue
      }
      lastUserTail = tail
      lastUserTs = ts
      segTextLen = 0
      pendingIdx = []
      out.push(m)
      continue
    }
    if (m.role === 'assistant') {
      segTextLen += messageText(m).replace(/\s+/g, '').length
      pendingIdx.push(out.length)
    }
    out.push(m)
  }
  if (collapsed > 0) console.log(`[Transcript] 聚合层折叠回合重放 ${collapsed} 条`)
  return out
}

/** 统计字符串中的换行数（readTailLines 用，避免反复 split 的 O(n²)） */
function countNewlines(s) {
  let n = 0
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++
  return n
}

/**
 * 倒读文件尾部 maxLines 行（不读全文件，Node 原生 openSync/readSync）。
 * 2026-11-28：workbench 历史加载只关心「最后的 100 条」——从尾部往前按 256KB 块读，
 * 攒够 maxLines 行即停。返回保持原文件顺序的行数组（过滤末尾空行）。
 */
function readTailLines(filePath, maxLines) {
  try {
    const size = statSync(filePath).size
    if (size <= 0) return []
    const fd = openSync(filePath, 'r')
    try {
      const CHUNK = 256 * 1024
      let offset = size
      let text = ''
      while (offset > 0) {
        const readSize = Math.min(CHUNK, offset)
        offset -= readSize
        const buf = Buffer.alloc(readSize)
        const { bytesRead } = readSync(fd, buf, 0, readSize, offset)
        text = buf.toString('utf-8', 0, bytesRead) + text
        if (countNewlines(text) >= maxLines) break
      }
      let lines = text.split('\n')
      // 去掉末尾空行（文件以 \n 结尾时 split 会多出一个空元素）
      while (lines.length && lines[lines.length - 1] === '') lines.pop()
      return lines.length > maxLines ? lines.slice(-maxLines) : lines
    } finally {
      closeSync(fd)
    }
  } catch {
    return []
  }
}

function readTranscript(transcriptPath, opts = {}) {
  if (!existsSync(transcriptPath)) return []
  
  // 2026-11-28：opts.tailLines 时只处理文件尾部 N 行（倒读），用于 workbench 历史加载；
  // 默认不传 = 原全量行为，其他会话读取不受影响。
  const lines = opts.tailLines
    ? readTailLines(transcriptPath, opts.tailLines)
    : readFileSync(transcriptPath, 'utf-8').trim().split('\n')

  // 先解析全部原始条目（需要 type=compaction 边界），再识别重放
  const entries = []
  for (const line of lines) {
    try { entries.push(JSON.parse(line)) } catch {}
  }
  const { dropUser, superseded } = detectTurnReplays(entries)

  const messages = []
  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx]
    try {
      if (entry.type === 'message' && entry.message) {
        if (dropUser.has(idx)) continue
        const msg = entry.message
        if (msg.role && msg.content) {
          let processedContent = msg.content
          
          // 用户消息：提取实际文本，去掉 Gateway 包装
          if (msg.role === 'user') {
            processedContent = extractUserText(msg.content)
          }
          
          // assistant 消息：过滤掉 toolResult 等非对话内容
          if (msg.role === 'assistant') {
            processedContent = filterAssistantContent(msg.content)
            // 如果过滤后为空，跳过
            if (Array.isArray(processedContent) && processedContent.length === 0) continue
          }
          
          // 跳过 toolResult 和 tool 角色的消息
          if (msg.role === 'toolResult' || msg.role === 'tool') continue
          
          messages.push({
            role: msg.role,
            content: processedContent,
            model: msg.model || entry.modelId,
            timestamp: new Date(entry.timestamp).getTime(),
            stopReason: msg.stopReason,
            ...(superseded.has(idx) ? { superseded: true } : {}),
          })
        }
      }
    } catch {}
  }
  return messages
}

// ============== Session 解析与列表 ==============

// 读取 sessions.json，返回原始 map
function readSessionsMap() {
  const sessionsJsonPath = '/root/.openclaw/agents/main/sessions/sessions.json'
  if (!existsSync(sessionsJsonPath)) return {}
  try {
    return JSON.parse(readFileSync(sessionsJsonPath, 'utf-8')) || {}
  } catch (e) {
    console.error('[Sessions] Error reading sessions.json:', e.message)
    return {}
  }
}

// 内部会话（不展示在历史会话列表中）
function isInternalSessionKey(key) {
  if (!key) return true
  if (key.includes(':subagent:')) return true        // 子任务会话
  if (key.includes(':cron:')) return true            // 定时任务会话
  if (key.includes(':heartbeat')) return true        // 心跳会话
  if (key.includes(':memory-scene-extract-')) return true
  if (key.includes(':memory-l1-extraction-')) return true
  if (key.includes(':analysis:')) return true        // 内部分析会话
  return false
}

// 从 displayName 提取会话展示名
function sessionDisplayName(key) {
  if (key === 'agent:main:main') return '主会话'
  if (key === 'agent:main:dashboard') return 'Dashboard 控制台'
  if (key === 'agent:main:dashboard:main') return 'Dashboard 主会话'
  if (key === 'agent:main:webchat:dashboard') return 'WebChat Dashboard'
  if (key.includes('ddingtalk:direct')) return '钉钉私聊'
  if (key.includes('ddingtalk:group')) return '钉钉群聊'
  if (key.includes('workspace:')) {
    const wsId = key.split(':').pop() || ''
    // 尝试从 workspaceStore 找到名称
    const ws = getAllWorkspaces().find(w => w.sessionKey === key)
    return ws ? `工作空间 · ${ws.name}` : `工作空间 ${wsId.slice(0, 8)}`
  }
  // 默认取 key 最后一段
  const parts = key.split(':')
  const last = parts[parts.length - 1] || key
  return last.length > 20 ? last.slice(0, 20) + '…' : last
}

/**
 * 解析会话引用 → { sessionKey, sessionId }
 * 支持三种输入：
 *  - 别名：dashboard / main
 *  - 完整 sessionKey：agent:main:xxx
 *  - sessionId（UUID）：在 sessions.json 反查 sessionKey
 * 解析失败返回 null
 */
/**
 * 2026-10-08：workbench 会话在 sessions.json 缺失时的旧 workspace 映射回退。
 * workspaceStore（workspaces.json）里旧空间迁移后 sessionKey=agent:main:workbench:{name}、id=ws_xxx；
 * 网关 sessions.json 里旧会话仍以 agent:main:workspace:ws_xxx 存在（迁移后未发消息则无 workbench 新会话）。
 */
function findLegacyWorkspaceKey(workbenchKey) {
  try {
    // 大小写不敏感匹配：workspaces.json 存 test-A（大写），gateway 归一化为 test-a（小写）
    const ws = getAllWorkspaces().find(w => (w.sessionKey || '').toLowerCase() === (workbenchKey || '').toLowerCase())
    if (ws?.id) return `agent:main:workspace:${ws.id}`
  } catch (err) {
    console.error('[Workspace] findLegacyWorkspaceKey error:', err.message)
  }
  return null
}

function resolveSessionRef(ref) {
  if (!ref) return null
  const sessionsData = readSessionsMap()

  // 1. 别名
  if (ref === 'dashboard') ref = 'agent:main:dashboard'
  else if (ref === 'main') ref = 'agent:main:main'

  // 2. 直接是 sessionKey
  if (ref.startsWith('agent:')) {
    const info = sessionsData[ref]
    // 2b. workbench 空间回退（2026-10-08）：agent:main:workbench:{name} 未在 sessions.json
    //     （9/29 迁移后未发消息、gateway 未建会话，如 test-A / 空间A-改）时，
    //     回退旧 workspace 会话（workspaces.json id → agent:main:workspace:ws_xxx）找回历史。
    if (!info && ref.startsWith('agent:main:workbench:')) {
      const legacyKey = findLegacyWorkspaceKey(ref)
      if (legacyKey) {
        const legacyInfo = sessionsData[legacyKey]
        return { sessionKey: ref, sessionId: legacyInfo?.sessionId || null, legacyKey }
      }
    }
    return { sessionKey: ref, sessionId: info?.sessionId || null }
  }

  // 3. sessionId（UUID）反查
  for (const [key, info] of Object.entries(sessionsData)) {
    if (info.sessionId === ref) {
      return { sessionKey: key, sessionId: info.sessionId }
    }
  }

  return null
}

function getSessions() {
  const sessionsData = readSessionsMap()
  const sessions = []

  for (const [key, sessionInfo] of Object.entries(sessionsData)) {
    // 过滤内部会话（subagent / cron / heartbeat 等）
    if (isInternalSessionKey(key)) continue

    sessions.push({
      key,
      sessionId: sessionInfo.sessionId || key,
      displayName: sessionDisplayName(key),
      channel: sessionInfo.lastChannel || 'internal',
      status: sessionInfo.status || 'done',
      model: sessionInfo.model || 'glm-5',
      totalTokens: sessionInfo.totalTokens || 0,
      contextTokens: sessionInfo.contextTokens || 200000,
      updatedAt: sessionInfo.updatedAt || sessionInfo.startedAt || Date.now(),
      type: 'main',
    })
  }

  // 按更新时间倒序（最新的在前）
  sessions.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))

  return sessions
}

// ============== 项目列表与文件树 API ==============

const WORKSPACE_DIR = '/root/.openclaw/workspace'

// 可预览的文本格式
const PREVIEWABLE_EXTENSIONS = ['.md', '.txt', '.json', '.yaml', '.yml', '.toml', '.ini', '.conf', '.log', '.env.example', '.html', '.htm', '.js', '.mjs', '.ts', '.tsx', '.css', '.scss', '.less', '.xml', '.svg', '.sh', '.bash', '.py', '.go', '.java', '.c', '.cpp', '.h', '.rs', '.vue', '.svelte']

// 特殊项目配置（memory-tdai 有两个目录）
const SPECIAL_PROJECTS = {
  'memory-tdai': {
    paths: ['/root/.openclaw/memory-tdai', '/root/.openclaw/extensions/memory-tdai'],
    labels: ['数据目录', '插件目录']
  }
}

// 扫描目录获取文件树
function scanDirectory(dirPath, maxDepth = 5, currentDepth = 0) {
  if (!existsSync(dirPath) || currentDepth >= maxDepth) return []
  
  const items = readdirSync(dirPath)
  const result = []
  
  for (const item of items) {
    // 忽略隐藏文件和特定目录
    if (item.startsWith('.') || item === 'node_modules' || item === 'dist' || item === '__pycache__') continue
    
    const fullPath = join(dirPath, item)
    try {
      const stats = statSync(fullPath)
      
      if (stats.isDirectory()) {
        result.push({
          name: item,
          type: 'folder',
          children: scanDirectory(fullPath, maxDepth, currentDepth + 1)
        })
      } else {
        const ext = extname(item)
        result.push({
          name: item,
          type: 'file',
          ext,
          previewable: PREVIEWABLE_EXTENSIONS.includes(ext),
          size: stats.size
        })
      }
    } catch (e) {
      // 忽略无法访问的文件
    }
  }
  
  // 排序：文件夹优先，然后按名称
  result.sort((a, b) => {
    if (a.type === b.type) return a.name.localeCompare(b.name)
    return a.type === 'folder' ? -1 : 1
  })
  
  return result
}

// 获取项目简介（从 README.md）
function getProjectDescription(projectPath) {
  const readmePath = join(projectPath, 'README.md')
  if (!existsSync(readmePath)) return '暂无简介'
  
  try {
    const content = readFileSync(readmePath, 'utf-8')
    // 取第一个标题后的第一段内容
    const lines = content.split('\n')
    let description = ''
    let foundTitle = false
    
    for (const line of lines) {
      if (line.startsWith('# ') || line.startsWith('## ')) {
        foundTitle = true
        continue
      }
      if (foundTitle && line.trim() && !line.startsWith('#') && !line.startsWith('>') && !line.startsWith('-') && !line.startsWith('*')) {
        description = line.trim()
        break
      }
    }
    
    // 如果没找到标题后的内容，取第一行非空内容
    if (!description) {
      for (const line of lines) {
        if (line.trim() && !line.startsWith('#') && !line.startsWith('>') && !line.startsWith('---')) {
          description = line.trim()
          break
        }
      }
    }
    
    return description.slice(0, 100) || '暂无简介'
  } catch (e) {
    return '暂无简介'
  }
}

// 统计文件数
function countFiles(tree) {
  let count = 0
  for (const item of tree) {
    if (item.type === 'file') count++
    else if (item.children) count += countFiles(item.children)
  }
  return count
}

// 执行命令
function execCommand(cmd, cwd) {
  try {
    const result = execSync(cmd, { cwd, encoding: 'utf-8', timeout: 5000, stdio: ['pipe', 'pipe', 'pipe'] })
    return { success: true, output: result }
  } catch (e) {
    return { success: false, output: e.stdout || e.stderr || e.message }
  }
}

async function handleAPI(url, res, req, body) {
  // ============== 工作流 API（复刻自 WorkBuddy DSL runner） ==============
  // GET /api/workflows - 列出可用工作流
  if (url === '/api/workflows' && req.method === 'GET') {
    try {
      const workflows = listWorkflows()
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ workflows }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }

  // POST /api/workflows/run - 启动工作流 { name, args }
  if (url === '/api/workflows/run' && req.method === 'POST') {
    try {
      const parsed = typeof body === 'string' ? JSON.parse(body) : body
      const name = parsed?.name
      const args = parsed?.args ?? ''
      if (!name) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '缺少 name 参数' }))
        return true
      }
      // wsBroadcast: 进度信号 → 全局广播 workflowProgress
      const wsBroadcast = (runId, rec) => {
        try {
          wsServer?.broadcastToAll?.({ type: 'workflowProgress', ...rec })
        } catch { /* 忽略广播失败 */ }
      }
      const run = await runWorkflowByName(name, args, { wsBroadcast })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ runId: run.runId, workflowName: run.workflowName, status: run.status, result: run.result }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }

  // GET /api/workflows/runs - 运行历史
  if (url === '/api/workflows/runs' && req.method === 'GET') {
    try {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ runs: getRunHistory() }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }

  // GET /api/workflows/runs/:runId - 运行详情（timeline + 结果）
  const runDetailMatch = url.match(/^\/api\/workflows\/runs\/([^/]+)$/)
  if (runDetailMatch && req.method === 'GET') {
    try {
      const detail = getRunDetail(runDetailMatch[1])
      if (!detail) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '运行不存在' }))
        return true
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ run: detail }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }

  // GET /api/system/info - 系统信息概览（监控面板）
  if (url === '/api/system/info' && req.method === 'GET') {
    try {
      // 运行时长（/proc/uptime 秒数）
      const uptimeRaw = readFileSync('/proc/uptime', 'utf-8').trim().split(/\s+/)[0]
      const uptimeSec = Math.floor(parseFloat(uptimeRaw) || 0)
      const d = Math.floor(uptimeSec / 86400)
      const h = Math.floor((uptimeSec % 86400) / 3600)
      const m = Math.floor((uptimeSec % 3600) / 60)

      // 内存（KB）
      const memRaw = readFileSync('/proc/meminfo', 'utf-8')
      const memTotal = parseInt(memRaw.match(/MemTotal:\s+(\d+)/)?.[1] || '0', 10)
      const memAvailable = parseInt(memRaw.match(/MemAvailable:\s+(\d+)/)?.[1] || '0', 10)
      const memUsedKb = Math.max(memTotal - memAvailable, 0)
      const memPercent = memTotal > 0 ? Math.round((memUsedKb / memTotal) * 100) : 0

      // CPU 负载
      const loadRaw = readFileSync('/proc/loadavg', 'utf-8').trim().split(/\s+/)

      // Gateway 连接状态
      let gateway = 'disconnected'
      try {
        const st = gatewayClient?.getState()
        if (st === 'connected') gateway = 'connected'
        else if (st === 'connecting' || st === 'authenticating') gateway = 'connecting'
      } catch { /* 保持 disconnected */ }

      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        uptime: `${d}天 ${h}时 ${m}分`,
        memory: `${(memUsedKb / 1048576).toFixed(1)}G / ${(memTotal / 1048576).toFixed(1)}G (${memPercent}%)`,
        cpu: `1m:${loadRaw[0]} 5m:${loadRaw[1]} 15m:${loadRaw[2]}`,
        gateway,
      }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }

  // GET /api/system/logs?lines=20 - Gateway 日志尾部（监控面板）
  if (url.startsWith('/api/system/logs') && req.method === 'GET') {
    try {
      const parsed = new URL(url, 'http://localhost')
      const lines = Math.min(Math.max(parseInt(parsed.searchParams.get('lines') || '20', 10) || 20, 1), 200)
      const result = execCommand(
        'export XDG_RUNTIME_DIR=/run/user/0; journalctl --user -u openclaw-gateway -n ' + lines + ' --no-pager -o short-iso',
        '/tmp'
      )
      const logs = result.output
        .split('\n')
        .filter((l) => l.trim())
        .map((l) => {
          // 剥掉 journalctl 前缀（时间 host node[pid]:），保留日志内容自身时间戳
          const m = l.match(/^\S+T\S+\s+\S+\s+\S+\[\d+\]:\s?(.*)$/)
          return m ? m[1] : l
        })
        .slice(-lines)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ logs }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }

  // GET /api/projects - 获取项目列表
  if (url === '/api/projects' && req.method === 'GET') {
    try {
      const items = readdirSync(WORKSPACE_DIR)
      const projects = []
      
      for (const item of items) {
        if (item.startsWith('.')) continue
        // 排除 claude-code-analysis 项目
        if (item === 'claude-code-analysis') continue
        
        const projectPath = join(WORKSPACE_DIR, item)
        try {
          const stats = statSync(projectPath)
          if (!stats.isDirectory()) continue
          
          // 检查是否是真正的项目（有 package.json 或 README.md 或 .git）
          const hasPackageJson = existsSync(join(projectPath, 'package.json'))
          const hasReadme = existsSync(join(projectPath, 'README.md'))
          const hasGit = existsSync(join(projectPath, '.git'))
          
          // 只展示有标识的项目
          if (!hasPackageJson && !hasReadme && !hasGit) continue
          
          const tree = scanDirectory(projectPath, 2) // 只扫描2层用于统计
          const fileCount = countFiles(tree)
          const description = getProjectDescription(projectPath)
          
          projects.push({
            name: item,
            description,
            fileCount,
            hasPackageJson,
            hasGit,
            path: projectPath,
            isSpecial: SPECIAL_PROJECTS[item] ? true : false
          })
        } catch (e) {
          // 忽略无法访问的目录
        }
      }
      
      // 添加特殊项目（不在 workspace 目录下的）
      for (const [name, config] of Object.entries(SPECIAL_PROJECTS)) {
        if (!projects.find(p => p.name === name)) {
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
            isSpecial: true
          })
        }
      }
      
      // 排序：有 package.json 的优先
      projects.sort((a, b) => {
        if (a.hasPackageJson !== b.hasPackageJson) return a.hasPackageJson ? -1 : 1
        return a.name.localeCompare(b.name)
      })
      
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ count: projects.length, projects }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }
  
  // GET /api/projects/:name - 获取单个项目详情
  const projectDetailMatch = url.match(/^\/api\/projects\/([^\/]+)$/)
  if (projectDetailMatch && req.method === 'GET') {
    const projectName = projectDetailMatch[1]
    
    try {
      // 特殊项目处理
      if (SPECIAL_PROJECTS[projectName]) {
        const special = SPECIAL_PROJECTS[projectName]
        const trees = special.paths.map((p, i) => ({
          label: special.labels[i],
          path: p,
          tree: scanDirectory(p, 5)
        }))
        
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          name: projectName,
          description: '四层记忆系统',
          isSpecial: true,
          trees,
          path: special.paths[0]
        }))
        return true
      }
      
      // 普通项目
      const projectPath = join(WORKSPACE_DIR, projectName)
      if (!existsSync(projectPath)) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '项目不存在' }))
        return true
      }
      
      const tree = scanDirectory(projectPath, 5)
      const description = getProjectDescription(projectPath)
      const changelogPath = join(projectPath, 'CHANGELOG.md')
      const hasChangelog = existsSync(changelogPath)
      const hasPackageJson = existsSync(join(projectPath, 'package.json'))
      const hasGit = existsSync(join(projectPath, '.git'))
      
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        name: projectName,
        description,
        tree,
        path: projectPath,
        hasChangelog,
        changelog: hasChangelog ? readFileSync(changelogPath, 'utf-8').slice(0, 5000) : null,
        hasPackageJson,
        hasGit
      }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }
  
    // GET /api/projects/:name/file - 获取文件内容
  const fileContentMatch = url.match(/\/api\/projects\/([^\/]+)\/file/)
  if (fileContentMatch && req.method === 'GET') {
    const projectName = fileContentMatch[1]
    // 修复 URL 解析 - req.url 可能包含 hash token 或完整 URL
    // 需要从原始 URL 中提取 query 参数
    const originalUrl = req.url || ''
    const queryIndex = originalUrl.indexOf('?')
    const queryStr = queryIndex >= 0 ? originalUrl.slice(queryIndex + 1) : ''
    const searchParams = new URLSearchParams(queryStr)
    const filePath = searchParams.get('path')
    const forcePreview = searchParams.get('force') === '1'
    
    if (!filePath) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '缺少 path 参数' }))
      return true
    }
    
    try {
      let fullPath
      // 特殊项目
      if (SPECIAL_PROJECTS[projectName]) {
        fullPath = filePath // 已经是完整路径
      } else {
        // 相对路径时加上项目根目录
        fullPath = filePath.startsWith('/') ? filePath : join(WORKSPACE_DIR, projectName, filePath)
      }
      
      if (!existsSync(fullPath)) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '文件不存在', requestedPath: fullPath }))
        return true
      }
      
      const ext = extname(fullPath)
      const stats = statSync(fullPath)
      
      // 限制文件大小（小于 100KB），除非强制预览
      if (!forcePreview && stats.size > 100000) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          path: filePath,
          ext,
          content: `文件过大 (${Math.round(stats.size/1024)}KB)，不支持预览`,
          previewable: false
        }))
        return true
      }
      
      // 强制预览时，不限制读取大小
      const content = readFileSync(fullPath, 'utf-8')
      
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        path: filePath,
        ext,
        content: forcePreview ? content : content.slice(0, 50000),
        previewable: PREVIEWABLE_EXTENSIONS.includes(ext) || forcePreview,
        truncated: !forcePreview && stats.size > 50000
      }))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }
  
  // POST /api/projects/:name/exec - 执行命令
  const execMatch = url.match(/^\/api\/projects\/([^\/]+)\/exec$/)
  if (execMatch && req.method === 'POST') {
    const projectName = execMatch[1]
    const { command } = JSON.parse(body)
    
    if (!command) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '缺少 command 参数' }))
      return true
    }
    
    try {
      let cwd
      if (SPECIAL_PROJECTS[projectName]) {
        cwd = SPECIAL_PROJECTS[projectName].paths[0]
      } else {
        cwd = join(WORKSPACE_DIR, projectName)
      }
      
      if (!existsSync(cwd)) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '项目不存在' }))
        return true
      }
      
      // 只允许特定命令
      const allowedCommands = ['git status', 'git log', 'gsd headless query', 'npm test', 'cat CHANGELOG.md']
      const isAllowed = allowedCommands.some(cmd => command.startsWith(cmd))
      
      if (!isAllowed) {
        res.writeHead(403, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '不允许执行此命令' }))
        return true
      }
      
      const result = execCommand(command, cwd)
      
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(result))
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return true
  }
  
  // GET /api/sessions
  if (url === '/api/sessions' && req.method === 'GET') {
    const sessions = getSessions()
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ count: sessions.length, sessions }))
    return true
  }
  
  // GET /api/skills - 实时技能列表（来自 Gateway skills.status，与 OpenClaw 同一数据源）
  // 支持 ?force=1 强制刷新缓存
  if (url === '/api/skills' && req.method === 'GET') {
    try {
      const force = new URL(req.url, 'http://localhost').searchParams.get('force') === '1'
      const skills = await fetchSkills(gatewayClient, { force })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        count: skills.length,
        skills,
        maxPerSend: MAX_SKILLS_PER_SEND,
        fetchedAt: Date.now(),
      }))
    } catch (error) {
      console.error('[Skills] Error:', error.message)
      res.writeHead(503, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '获取技能列表失败: ' + error.message }))
    }
    return true
  }
  
  // GET /api/sessions/:ref/messages
  // :ref 支持别名(dashboard/main)、sessionId(UUID)、或 encodeURIComponent 后的完整 sessionKey
  const messagesMatch = url.match(/^\/api\/sessions\/([^\/]+)\/messages$/)
  if (messagesMatch && req.method === 'GET') {
    const ref = decodeURIComponent(messagesMatch[1])
    const resolved = resolveSessionRef(ref)

    if (!resolved) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '会话不存在', ref }))
      return true
    }

    const { sessionKey, sessionId } = resolved

    if (!sessionId) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        sessionKey,
        sessionId: null,
        messages: [],
        truncated: false,
        // 2026-10-26：显式标记「非权威」——客户端据此保留本地历史，不得清屏
        authoritative: false,
        reason: 'session-uninitialized',
        error: '会话未初始化',
      }))
      return true
    }

    const transcriptPath = `/root/.openclaw/agents/main/sessions/${sessionId}.jsonl`

    // 2026-10-26：发送瞬间 transcript 可能尚未落盘（sessions.json 已指向新 sessionId）。
    // 先做一次 ~120ms 的短重试，降低「瞬时读空」概率；仍缺失则明确标记非权威。
    if (!existsSync(transcriptPath)) {
      await new Promise((r) => setTimeout(r, 120))
    }

    if (!existsSync(transcriptPath)) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        sessionKey,
        sessionId,
        messages: [],
        truncated: false,
        authoritative: false,
        reason: 'transcript-missing',
        error: '会话文件不存在',
      }))
      return true
    }

    const messagesBase = readTranscript(transcriptPath)

    // 工作台（workbench）空间历史合并（2026-09-07 + 2026-10-08 多链聚合）：
    // 空间完整历史 = 所有关联链（legacy 旧链 + workbench 当前链 + gateway 小写归一化变体）
    // 的「当前 transcript + .reset 历史」聚合去重。覆盖：
    //  ① 迁移后未建会话（legacy 回退，test-A/空间A-改）
    //  ② gateway sessionKey 小写归一化（test-A → test-a）导致的新旧会话分离
    let messages = messagesBase
    if (sessionKey.startsWith('agent:main:workbench:')) {
      handleSessionsChanged({ sessionKey, session: { sessionId } })
      const sessionsData = readSessionsMap()
      const chainKeys = []
      // 当前 key + 小写归一化变体（gateway 行为）
      chainKeys.push(sessionKey)
      const lc = 'agent:main:workbench:' + sessionKey.slice('agent:main:workbench:'.length).toLowerCase()
      if (lc !== sessionKey) chainKeys.push(lc)
      // legacy 旧链（大小写不敏感主动查找，不依赖 resolved——小写 key 访问时 resolve 不到 legacy）
      const legacyKey = findLegacyWorkspaceKey(sessionKey) || resolved.legacyKey
      if (legacyKey) chainKeys.push(legacyKey)

      // 2026-11-28：尾部窗口聚合 + 短缓存（冷 0.55s → 目标 <80ms，热 <10ms）
      const fp = computeAggregateFingerprint(chainKeys)
      const cacheHit = aggregateCache.get(sessionKey)
      if (cacheHit && cacheHit.fp === fp && Date.now() - cacheHit.at < AGG_CACHE_TTL_MS) {
        messages = cacheHit.messages
        console.log(`[Workspace] aggregate(cache) ${sessionKey}: ${messages.length} msgs`)
      } else {
        const seen = new Set()
        const allMessages = []
        // 每个链 key 累积尾部窗口（当前 transcript → 最新 .reset → … → 最旧），池 ≥ 200 条即停
        for (const k of chainKeys) {
          try {
            const { pool } = loadWorkspaceHistoryTail(k, 200, 800)
            allMessages.push(...pool)
          } catch (err) {
            console.error(`[Workspace] tail history load error for ${k}:`, err.message)
          }
        }
        // 池内：排序 + 去重（timestamp + role + 内容前40字）——判定上下文都在池内，结果与全量一致
        allMessages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
        messages = allMessages.filter(m => {
          const key = `${m.timestamp || 0}|${m.role || ''}|${JSON.stringify(m.content || '').slice(0, 40)}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        // 兜底①：为空则强制全量重扫（与 workspace 端点一致，保留原 forceRefresh 路径）
        if (messages.length === 0) {
          const forcedKey = legacyKey || sessionKey
          messages = loadWorkspaceHistory(forcedKey, true)
        }
        // 兜底②（2026-10-26 语义保留）：聚合结果比「当前 transcript 尾部基线」还少 → 链条读取不全。
        // tail 模式下 messagesBase 是全量基线，改用当前 transcript 的尾部窗口做比较，避免二次全量。
        if (messages.length < messagesBase.length) {
          const tailBase = readTranscript(transcriptPath, { tailLines: 800 })
          if (messages.length < tailBase.length) {
            const seen2 = new Set()
            messages = [...messages, ...tailBase]
              .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
              .filter((m) => {
                const k = `${m.timestamp || 0}|${m.role || ''}|${JSON.stringify(m.content || '').slice(0, 40)}`
                if (seen2.has(k)) return false
                seen2.add(k)
                return true
              })
            console.warn(`[Workspace] aggregate incomplete for ${sessionKey}: union → ${messages.length} msgs`)
          }
        }
        // 最终防线（2026-11-28）：取最后 100 条前做去重键检查——若仍有重复键（理论上不该发生），
        // 宁可丢弃后者，绝不显示重复。
        if (messages.length > 100) {
          const last100 = messages.slice(-100)
          const seenF = new Set()
          const deduped = []
          for (const m of last100) {
            const key = `${m.timestamp || 0}|${m.role || ''}|${JSON.stringify(m.content || '').slice(0, 40)}`
            if (seenF.has(key)) continue
            seenF.add(key)
            deduped.push(m)
          }
          if (deduped.length !== last100.length) {
            console.warn(`[Workspace] final-dedup ${sessionKey}: ${last100.length - deduped.length} dup dropped in last-100`)
          }
          messages = deduped
        }
        aggregateCache.set(sessionKey, { at: Date.now(), fp, messages })
        console.log(`[Workspace] aggregate ${sessionKey}: ${messages.length} msgs (current ${messagesBase.length}, chainKeys ${chainKeys.length})`)
      }
    }

    // 聚合层再做一次「回合重放」折叠（2026-10-27）：
    // .reset 归档历史里可能又带回被压缩前的同一条 user 消息，单文件层面的折叠覆盖不到。
    // 判据：同一条 user 文本重复出现，且期间 assistant 没有任何文本输出（被压缩 / failover 打断）。
    messages = collapseTurnReplays(messages)

    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      sessionKey,
      sessionId,
      messages: messages.slice(-100),
      truncated: messages.length > 100,
      // 2026-10-26：权威标记。客户端在 false / 空结果 / 条数缩小时一律保留本地历史
      authoritative: messages.length > 0,
      reason: messages.length > 0 ? 'ok' : 'empty',
    }))
    return true
  }

  // POST /api/sessions/:ref/send - 按真实 sessionKey 路由，支持历史会话继续对话
  // :ref 支持别名(dashboard/main)、sessionId(UUID)、或 encodeURIComponent 后的完整 sessionKey
  const sendMatch = url.match(/^\/api\/sessions\/([^\/]+)\/send$/)
  if (sendMatch && req.method === 'POST') {
    try {
      const ref = decodeURIComponent(sendMatch[1])
      const bodyData = JSON.parse(body)
      let message = bodyData.message || ''
      const skills = Array.isArray(bodyData.skills) ? bodyData.skills : []
      const resolved = resolveSessionRef(ref)

      if (!resolved) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '会话不存在', ref }))
        return true
      }

      const { sessionKey } = resolved

      // ===== 工作流路由（复刻 DSL 引擎 · 仅 dashboard 前端触发）=====
      // 触发：消息前缀 `wf:<name>: <args>` 或 bodyData.workflow 字段
      // 边界：钉钉/控制台消息走 Gateway 渠道，不进此路由 → 天然不影响 OpenClaw 自身机制
      let workflowName = bodyData.workflow || null
      let workflowArgs = message
      const wfPrefix = message.match(/^wf:([A-Za-z0-9_-]+):?\s*([\s\S]*)$/)
      if (wfPrefix) {
        workflowName = wfPrefix[1]
        workflowArgs = wfPrefix[2].trim() || message
      }
      if (workflowName) {
        try {
          const wfNames = listWorkflows().map((w) => w.name)
          if (!wfNames.includes(workflowName)) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: `工作流不存在: ${workflowName}（可用: ${wfNames.join(', ')}）` }))
            return true
          }
          // 异步启动（不阻塞 send 响应），进度/结果走 WS 全局广播
          const wsBroadcast = (runId, rec) => {
            try { wsServer?.broadcastToAll?.({ type: 'workflowProgress', ...rec }) } catch { /* 忽略 */ }
          }
          runWorkflowByName(workflowName, workflowArgs, { wsBroadcast })
            .then((run) => {
              console.log(`[Send][workflow] finished: ${run.runId} status=${run.status} duration=${run.durationMs}ms`)
            })
            .catch((err) => {
              console.error(`[Send][workflow] error: ${err.message}`)
            })
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ success: true, workflowStarted: true, workflowName, message: `工作流 ${workflowName} 已启动（进度见对话实时流）` }))
        } catch (e) {
          console.error('[Send][workflow] 启动失败:', e.message)
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: `工作流启动失败: ${e.message}` }))
        }
        return true
      }

      // 技能注入：解析技能全文拼入消息（best-effort，失败则回退纯消息）
      let injected = []
      let missing = []
      if (skills.length > 0) {
        try {
          const skillList = await fetchSkills(gatewayClient)
          const resolved = resolveSkillsByKeys(skills, skillList)
          const built = buildInjectedMessage(message, resolved.found)
          // 用注入后的消息
          message = built.message
          injected = built.injected
          missing = [...new Set([...resolved.missing, ...built.missing])]
        } catch (err) {
          console.error('[Send] Skill inject error:', err.message)
        }
      }

      // 专家团编排注入（程序化硬生效 2026-09-07）：
      // 前端选专家包+模式 → 此处调 orchestrator.js 程序生成执行规划（run_id 审计）→ 结构化注入消息，
      // main 收到的是明确 spawn 动作序列（非软约束文本），编排方式由代码决定、模型无法即兴改流程。
      // 2026-09-08 增强：①同需求短窗口去重（防连发产生多任务多收尾）②收尾契约固化（交付.md 位置+幂等）
      const expertPack = bodyData.expertPack
      const expertMode = bodyData.expertMode
      if (expertPack) {
        const spaceName = bodyData.spaceName ||
          (sessionKey.startsWith('agent:main:workbench:') ? sessionKey.slice('agent:main:workbench:'.length) : 'default')
        const dedupKey = `${spaceName}|${expertPack}|${(message || '').trim().slice(0, 100)}`
        const prevOrch = recentOrchestrations.get(dedupKey)
        const now = Date.now()
        if (prevOrch && now - prevOrch.ts < ORCH_DEDUP_WINDOW_MS) {
          // 命中去重：不重复创建任务、不重复 spawn 专家，读 status.md 按状态给准确提示
          const prevTaskDir = `/root/workbench/spaces/${spaceName}/tasks/${prevOrch.taskId}`
          let st = 'pending'
          let statusNote = '任务已创建（status=pending，等待 Leader 启动）'
          try {
            const statusText = readFileSync(join(prevTaskDir, 'status.md'), 'utf8')
            const m = statusText.match(/status:\s*(\w+)/)
            if (m) st = m[1]
          } catch {}
          if (st === 'delivered') statusNote = `任务已完成（交付.md 已写入 ${prevTaskDir}）`
          else if (st === 'running') statusNote = '任务执行中（专家已启动，等待交付）'
          message = `${message}\n\n【系统提示 · 编排去重】检测到该空间 ${Math.round((now - prevOrch.ts) / 1000)} 秒内已有相同需求的专家编排（taskId=${prevOrch.taskId}, runId=${prevOrch.runId}, status=${st}）。${statusNote}。本消息不重复创建任务、不重复 spawn 专家。请作为 Leader 读 ${prevTaskDir}/status.md 按状态机处理：未交付（pending/running）则按需补写 交付.md 至任务目录根（写前检查已存在则跳过）；已交付（delivered）则直接回执交付摘要。`
          console.log(`[Send][expertPack] DEDUP hit task=${prevOrch.taskId} status=${st} ${Math.round((now - prevOrch.ts) / 1000)}s ago key=${dedupKey.slice(0, 60)}`)
        } else {
          try {
            const orchMod = await import('/root/workbench/orchestrator/orchestrator.js')
            const Orchestrator = orchMod.Orchestrator || (orchMod.default && orchMod.default.Orchestrator)
            const orch = new Orchestrator()
            const taskId = `TASK-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Date.now().toString(36).slice(-4).toUpperCase()}`
            const taskDir = `/root/workbench/spaces/${spaceName}/tasks/${taskId}`
            const artifactsDir = `${taskDir}/artifacts`
            const plan = orch.orchestrate(expertPack, { taskId, inputPath: taskDir, artifactsDir, mode: expertMode || undefined })
            const actions = orch.buildExecutionPlan(plan)
            message = `${message}\n\n【专家团编排指令 · ${expertPack} · run=${plan.runId}】\n` +
              `请作为 Leader 严格按下述程序化执行规划执行（由 orchestrator.js 生成，勿自行变更流程/阶段顺序）：\n` +
              `- 任务目录：${taskDir}（orchestrator 已自动创建并初始化 status.md：status=pending）\n` +
              `- 执行规划（buildExecutionPlan 输出）：\n\`\`\`json\n${JSON.stringify(actions, null, 2)}\n\`\`\`\n` +
              `- 任务状态机（所有模式通用，收尾判定=读文件不靠记忆）：\n` +
              `  ① 收到本指令先读 ${taskDir}/status.md：status=delivered → 直接回执"已有交付"不再执行；status=pending → 更新为 running 后按规划执行\n` +
              `  ② 按规划用 sessions_spawn 创建专家（sessionKey 已指定，task 文本注入专家身份），等待各专家 FINAL_ANSWER 回执；` +
              `流程 B 在全部成员完成后 spawn 队长汇总写 交付.md（任务目录根，非 artifacts/）\n` +
              `  ③ 收尾（所有模式通用）：检查任务目录根 交付.md——不存在 → 写入并更新 status=delivered；` +
              `已存在 → 跳过写入，回执标注 already-delivered 并更新 status=delivered\n` +
              `  ④ 同一任务只按状态机推进一次，不得因后续指令/新消息对同一任务重复收尾\n` +
              `- 全部完成后回执：交付摘要 + run_id（logs/orchestration/ 可审计）`
            recentOrchestrations.set(dedupKey, { taskId, runId: plan.runId, ts: now })
            console.log(`[Send][expertPack] pack=${expertPack} mode=${expertMode || plan.mode} runId=${plan.runId} taskId=${taskId} space=${spaceName}`)
          } catch (err) {
            console.error('[Send] Orchestration inject error:', err.message)
          }
        }
      }

      console.log('[Send] sessionKey:', sessionKey, 'message:', (message || '').slice(0, 50), 'skills:', injected.length ? injected.join(',') : 'none', missing.length ? 'missing:' + missing.join(',') : '', 'expertPack:', expertPack || 'none')

      // 确保已订阅该会话（历史会话可能未在启动时订阅）
      if (gatewayClient) {
        gatewayClient.subscribe([sessionKey]).catch(err => {
          console.error('[Gateway] Failed to subscribe to session:', sessionKey, err.message)
        })
      }

      if (!gatewayClient) {
        console.error('[Send] Failed: gateway not connected')
        res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Gateway 未连接，请稍后重试' }))
        return true
      }

      const result = await gatewayClient.sendMessage(sessionKey, message)

      console.log('[Send] Message sent:', result.runId)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: true, runId: result.runId, status: result.status, sessionKey, injectedSkills: injected, missingSkills: missing }))
    } catch (error) {
      console.error('[Send] Error:', error.message)
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: error.message }))
    }
    return true
  }

  // POST /api/sessions/:ref/stop - 停止当前生成（2026-10-27 C 档）
  // 转发 Gateway sessions.abort（scope: operator.write）；ref 支持 dashboard/main/UUID/完整 sessionKey
  const stopMatch = url.match(/^\/api\/sessions\/([^\/]+)\/stop$/)
  if (stopMatch && req.method === 'POST') {
    try {
      const ref = decodeURIComponent(stopMatch[1])
      let keyFromBody = ''
      try { keyFromBody = JSON.parse(body || '{}').sessionKey || '' } catch { /* ignore */ }
      const resolvedStop = resolveSessionRef(ref) || (keyFromBody ? { sessionKey: keyFromBody } : null)
      if (!resolvedStop) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '会话不存在', ref }))
        return true
      }
      if (!gatewayClient || gatewayClient.getState?.() !== 'connected') {
        res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Gateway 未连接，请稍后重试' }))
        return true
      }
      const targetKey = resolvedStop.sessionKey || keyFromBody
      const result = await gatewayClient.request('sessions.abort', { key: targetKey })
      console.log('[Stop] aborted:', targetKey)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: true, sessionKey: targetKey, result }))
    } catch (error) {
      console.error('[Stop] Error:', error.message)
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: error.message }))
    }
    return true
  }
  
  // ============== 工作空间 API ==============
  
  // GET /api/workspaces - 获取所有工作空间
  if (url === '/api/workspaces' && req.method === 'GET') {
    const workspaces = getAllWorkspaces()
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ count: workspaces.length, workspaces }))
    return true
  }
  
  // POST /api/workspaces - 创建工作空间
  if (url === '/api/workspaces' && req.method === 'POST') {
    try {
      const { name } = JSON.parse(body)
      if (!name || !name.trim()) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '工作空间名称不能为空' }))
        return true
      }
      
      const workspace = createWorkspace(name)
      console.log('[Workspace] Created:', workspace.id, workspace.name)
      
      // 订阅新工作空间的会话
      if (gatewayClient) {
        gatewayClient.subscribe([workspace.sessionKey]).catch(err => {
          console.error('[Gateway] Failed to subscribe to workspace session:', err.message)
        })
      }
      
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: true, workspace }))
    } catch (error) {
      console.error('[Workspace] Create error:', error.message)
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: error.message }))
    }
    return true
  }
  
  // PUT /api/workspaces/:id - 重命名工作空间
  const wsRenameMatch = url.match(/^\/api\/workspaces\/([^\/]+)$/)
  if (wsRenameMatch && req.method === 'PUT') {
    const wsId = wsRenameMatch[1]
    try {
      const { name } = JSON.parse(body)
      if (!name || !name.trim()) {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '名称不能为空' }))
        return true
      }
      
      const workspace = renameWorkspace(wsId, name)
      if (!workspace) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: '工作空间不存在' }))
        return true
      }
      
      console.log('[Workspace] Renamed:', wsId, '->', workspace.name)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: true, workspace }))
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: error.message }))
    }
    return true
  }
  
  // DELETE /api/workspaces/:id - 删除工作空间
  const wsDeleteMatch = url.match(/^\/api\/workspaces\/([^\/]+)$/)
  if (wsDeleteMatch && req.method === 'DELETE') {
    const wsId = wsDeleteMatch[1]
    const workspace = getWorkspaceById(wsId)
    
    if (!workspace) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '工作空间不存在' }))
      return true
    }
    
    const deleted = deleteWorkspace(wsId)
    if (!deleted) {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '删除失败' }))
      return true
    }
    
    console.log('[Workspace] Deleted:', wsId, workspace.name)
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ success: true }))
    return true
  }
  
  // GET /api/workspaces/:id/messages - 获取工作空间对话历史
  const wsMessagesMatch = url.match(/^\/api\/workspaces\/([^\/]+)\/messages$/)
  if (wsMessagesMatch && req.method === 'GET') {
    const wsId = wsMessagesMatch[1]
    const workspace = getWorkspaceById(wsId)
    
    if (!workspace) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '工作空间不存在' }))
      return true
    }
    
    // 从 sessions.json 获取 sessionId
    const sessionsJsonPath = '/root/.openclaw/agents/main/sessions/sessions.json'
    let sessionId = null
    
    try {
      const sessionsData = JSON.parse(readFileSync(sessionsJsonPath, 'utf-8'))
      const wsSession = sessionsData[workspace.sessionKey]
      if (wsSession) {
        sessionId = wsSession.sessionId
      }
    } catch (e) {
      console.error('[Workspace] Error reading sessions.json:', e.message)
    }
    
    // 确保内存 chain 包含当前 sessionId（供 .reset 历史匹配使用）
    if (sessionId) {
      handleSessionsChanged({ sessionKey: workspace.sessionKey, session: { sessionId } })
    }
    
    // 从 transcript 文件获取历史消息（transcript 是已完成消息的 source of truth）
    let allMessages = []
    if (sessionId) {
      const transcriptPath = `/root/.openclaw/agents/main/sessions/${sessionId}.jsonl`
      if (existsSync(transcriptPath)) {
        allMessages = readTranscript(transcriptPath)
      }
    }
    
    // 加载 .reset 文件中的历史消息（Gateway compaction 产生的）
    let historyMessages = loadWorkspaceHistory(workspace.sessionKey)
    if (historyMessages.length > 0) {
      allMessages = [...historyMessages, ...allMessages]
    }
    
    // 方案C兜底：transcript 存在但历史仍为空时，疑似 compaction 后缓存滞后
    // （新 transcript 刚建、.reset 已有历史但缓存返回空），强制重扫 .reset
    if (sessionId && allMessages.length === 0) {
      console.log(`[Workspace] Empty history for ${workspace.name}, force-rescan reset files...`)
      historyMessages = loadWorkspaceHistory(workspace.sessionKey, true)
      if (historyMessages.length > 0) {
        allMessages = [...historyMessages, ...allMessages]
      }
    }
    
    // 只有当 transcript 为空时（会话刚创建，消息还没写入），才使用 cache
    if (allMessages.length === 0) {
      const cachedMessages = messageCache?.getMessages(workspace.sessionKey) || []
      allMessages = [...cachedMessages]
    }
    
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      workspace,
      sessionId,
      messages: allMessages.slice(-100),
      truncated: allMessages.length > 100,
    }))
    return true
  }
  
  // POST /api/workspaces/:id/send - 发送消息到工作空间
  const wsSendMatch = url.match(/^\/api\/workspaces\/([^\/]+)\/send$/)
  if (wsSendMatch && req.method === 'POST') {
    const wsId = wsSendMatch[1]
    const workspace = getWorkspaceById(wsId)
    
    if (!workspace) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: '工作空间不存在' }))
      return true
    }
    
    try {
      const bodyData = JSON.parse(body)
      let message = bodyData.message || ''
      const skills = Array.isArray(bodyData.skills) ? bodyData.skills : []

      // 技能注入：解析技能全文拼入消息（best-effort，失败则回退纯消息）
      let injected = []
      let missing = []
      if (skills.length > 0) {
        try {
          const skillList = await fetchSkills(gatewayClient)
          const resolved = resolveSkillsByKeys(skills, skillList)
          const built = buildInjectedMessage(message, resolved.found)
          message = built.message
          injected = built.injected
          missing = [...new Set([...resolved.missing, ...built.missing])]
        } catch (err) {
          console.error('[Workspace] Skill inject error:', err.message)
        }
      }

      console.log('[Workspace] Send to', workspace.name, ':', message.slice(0, 50), 'skills:', injected.length ? injected.join(',') : 'none', missing.length ? 'missing:' + missing.join(',') : '')
      
      if (!gatewayClient) {
        console.error('[Workspace] Send failed: gateway not connected')
        res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Gateway 未连接，请稍后重试' }))
        return true
      }
      
      const result = await gatewayClient.sendMessage(workspace.sessionKey, message)
      
      console.log('[Workspace] Message sent:', result.runId)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: true, runId: result.runId, status: result.status, injectedSkills: injected, missingSkills: missing }))
    } catch (error) {
      console.error('[Workspace] Send error:', error.message)
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: error.message }))
    }
    return true
  }

  // ========== Workbench API（D3 2026-09-04）==========
  const WB_ROOT = '/root/workbench'

  // GET /api/workbench/experts - 专家包清单
  if (url === '/api/workbench/experts' && req.method === 'GET') {
    const expertsDir = join(WB_ROOT, 'experts')
    const experts = []
    if (existsSync(expertsDir)) {
      for (const dir of readdirSync(expertsDir)) {
        const p = join(expertsDir, dir)
        if (!statSync(p).isDirectory()) continue
        const pluginPath = join(p, 'plugin.json')
        if (!existsSync(pluginPath)) { experts.push({ name: dir, hasPlugin: false }); continue }
        try {
          const cfg = JSON.parse(readFileSync(pluginPath, 'utf-8'))
          experts.push({
            name: cfg.name || dir, version: cfg.version, expertType: cfg.expertType,
            entryAgent: cfg.entryAgent,
            displayName: cfg.displayName?.zh || cfg.name || dir,
            description: cfg.description,
            members: (cfg.members || []).map((m) => ({ id: m.id, displayName: m.displayName?.zh || m.id, role: m.role })),
            orchestration: cfg.orchestration || null, hasPlugin: true,
          })
        } catch { experts.push({ name: dir, hasPlugin: false }) }
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ count: experts.length, experts }))
    return true
  }

  // GET /api/workbench/spaces - 工作空间列表（统一工作区：workbench 空间 + 历史 workspace 移植）
  if (url === '/api/workbench/spaces' && req.method === 'GET') {
    const spacesDir = join(WB_ROOT, 'spaces')
    const spaces = []
    if (existsSync(spacesDir)) {
      // 已迁移的旧 workspace（目录同名 + 存在于 workspaces.json）→ 归 legacy 展示（前端 legacy 列表已指向 workbench 会话）
      const legacyByName = new Map(getAllWorkspaces().map(w => [w.name, w.sessionKey]))
      for (const name of readdirSync(spacesDir)) {
        const p = join(spacesDir, name)
        if (!statSync(p).isDirectory()) continue
        const tasksDir = join(p, 'tasks')
        let taskCount = 0, lastTask = null
        try {
          if (existsSync(tasksDir)) {
            const tasks = readdirSync(tasksDir).filter((t) => statSync(join(tasksDir, t)).isDirectory())
            taskCount = tasks.length
            if (taskCount > 0) {
              const latest = tasks.slice().sort().reverse()[0]
              lastTask = { name: latest, files: readdirSync(join(tasksDir, latest)).filter((f) => !f.startsWith('.')) }
            }
          }
        } catch {}
        if (legacyByName.has(name)) {
          // 旧空间已迁移：legacy 展示（sessionKey 已指向 agent:main:workbench:<name>），前端点击走 workbench 会话
          spaces.push({ name, taskCount, lastTask, kind: 'legacy', sessionKey: legacyByName.get(name) })
        } else {
          spaces.push({ name, taskCount, lastTask, kind: 'workbench' })
        }
      }
    }
    // 历史工作空间移植：旧 workspace 一并返回（保留原 sessionKey → 历史对话可见）
    for (const ws of getAllWorkspaces()) {
      if (spaces.some((s) => s.name === ws.name)) continue
      spaces.push({ name: ws.name, taskCount: 0, lastTask: null, kind: 'legacy', sessionKey: ws.sessionKey })
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ count: spaces.length, spaces }))
    return true
  }

  // POST /api/workbench/spaces - 创建空间
  if (url === '/api/workbench/spaces' && req.method === 'POST') {
    let postBody = {}
    try { postBody = JSON.parse(body || '{}') } catch {}
    const name = (postBody.name || '').trim()
    if (!name || /[\/\\]/.test(name)) {
      res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '无效空间名' })); return true
    }
    const dir = join(WB_ROOT, 'spaces', name)
    if (existsSync(dir)) {
      res.writeHead(409, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '空间已存在' })); return true
    }
    mkdirSync(join(dir, 'tasks'), { recursive: true })
    mkdirSync(join(dir, 'shared'), { recursive: true })
    writeFileSync(join(dir, 'README.md'), `# 工作空间：${name}\n\n> 由 dashboard 工作台创建（D3）\n`, 'utf-8')
    res.writeHead(201, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, name }))
    return true
  }

  // GET /api/workbench/spaces/:name/tasks - 空间任务列表
  const wbTasksMatch = url.match(/^\/api\/workbench\/spaces\/([^/]+)\/tasks$/)
  if (wbTasksMatch && req.method === 'GET') {
    const tasksDir = join(WB_ROOT, 'spaces', wbTasksMatch[1], 'tasks')
    if (!existsSync(tasksDir)) {
      res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '空间不存在' })); return true
    }
    const tasks = readdirSync(tasksDir).filter((t) => statSync(join(tasksDir, t)).isDirectory())
      .map((t) => {
        const files = {}
        const collect = (dir, prefix = '') => {
          try {
            readdirSync(dir).forEach((f) => {
              if (f.startsWith('.')) return
              const fp = join(dir, f)
              const rel = prefix ? `${prefix}/${f}` : f
              if (statSync(fp).isDirectory()) collect(fp, rel)
              else if (f.endsWith('.md') || f.endsWith('.json')) files[rel] = statSync(fp).size
            })
          } catch {}
        }
        collect(join(tasksDir, t))
        return { name: t, files }
      }).sort((a, b) => b.name.localeCompare(a.name))
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ space: wbTasksMatch[1], tasks }))
    return true
  }

  // GET /api/workbench/spaces/:name/file?path= - 读空间内文件内容（防路径穿越）
  const wbFileMatch = url.match(/^\/api\/workbench\/spaces\/([^/]+)\/file(?:$|\?)/)
  if (wbFileMatch && req.method === 'GET') {
    const u = new URL(url, 'http://localhost')
    const relPath = u.searchParams.get('path') || ''
    const spaceName = wbFileMatch[1]
    if (/[\/\\]/.test(spaceName) || relPath.includes('..')) {
      res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '非法路径' })); return true
    }
    const full = join(WB_ROOT, 'spaces', spaceName, relPath)
    if (!full.startsWith(join(WB_ROOT, 'spaces', spaceName)) || !existsSync(full) || statSync(full).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '文件不存在' })); return true
    }
    const content = readFileSync(full, 'utf-8').slice(0, 20000)
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ path: relPath, content }))
    return true
  }

  // GET/POST /api/workbench/space-team?space= - 读写空间专家配置（team.json）
  if (url.startsWith('/api/workbench/space-team') && (req.method === 'GET' || req.method === 'POST')) {
    const u = new URL(url, 'http://localhost')
    const spaceName = u.searchParams.get('space')
    if (!spaceName || /[\/\\]/.test(spaceName)) {
      res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '缺少 space 参数' })); return true
    }
    const teamFile = join(WB_ROOT, 'spaces', spaceName, 'team.json')
    if (req.method === 'GET') {
      let members = []
      try { if (existsSync(teamFile)) members = JSON.parse(readFileSync(teamFile, 'utf-8')).members || [] } catch {}
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ space: spaceName, members }))
      return true
    }
    // POST：写成员配置
    let postBody = {}
    try { postBody = JSON.parse(body || '{}') } catch {}
    const members = Array.isArray(postBody.members) ? postBody.members.filter((m) => typeof m === 'string') : []
    mkdirSync(join(WB_ROOT, 'spaces', spaceName), { recursive: true })
    writeFileSync(teamFile, JSON.stringify({ space: spaceName, members, updatedAt: new Date().toISOString() }, null, 2), 'utf-8')
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, members }))
    return true
  }

  // DELETE /api/workbench/spaces/:name - 统一删除（workbench 空间归档；legacy 旧空间删 workspaceStore 记录）
  const wbDelMatch = url.match(/^\/api\/workbench\/spaces\/([^/]+)$/)
  if (wbDelMatch && req.method === 'DELETE') {
    const dir = join(WB_ROOT, 'spaces', wbDelMatch[1])
    if (!existsSync(dir)) {
      // legacy：删除 workspaceStore 记录（读取/新建/删除统一走新路径）
      const legacyWs = getAllWorkspaces().find(w => w.name === wbDelMatch[1])
      if (legacyWs) {
        deleteWorkspace(legacyWs.id)
        console.log('[Workbench] Deleted legacy workspace:', legacyWs.name)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, archivedTo: 'legacy-deleted', legacy: true }))
        return true
      }
      res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '空间不存在' })); return true
    }
    const archiveDir = join(WB_ROOT, 'archive')
    mkdirSync(archiveDir, { recursive: true })
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const dest = join(archiveDir, `${wbDelMatch[1]}-${ts}`)
    renameSync(dir, dest)
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, archivedTo: dest }))
    return true
  }

  return false
}

// ============== Server ==============

const server = createServer(async (req, res) => {
  const url = req.url || '/'
  
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  
  if (req.method === 'OPTIONS') {
    res.writeHead(200)
    res.end()
    return
  }
  
  // 读取 POST body
  let body = ''
  if (req.method === 'POST' || req.method === 'PUT') {
    req.on('data', (chunk) => body += chunk)
    await new Promise((resolve) => req.on('end', resolve))
  }
  
  // ============== 认证检查 ==============
  
  // 1. 检查 URL 中的 hash token（类似 WebUI basePath）
  // 修改正则：支持 query 参数，不再要求字符串结束
  const hashMatch = url.match(/^\/([a-f0-9]{64})(\/[^\?]*)?/)
  let accessToken = null
  let cleanUrl = url
  
  if (hashMatch) {
    accessToken = hashMatch[1]
    // 保留 query 参数
    const pathPart = hashMatch[2] || '/'
    const queryPart = url.includes('?') ? url.slice(url.indexOf('?')) : ''
    cleanUrl = pathPart + queryPart
  }
  
  // 2. 检查 query 参数中的 token
  const queryMatch = url.match(/[?&]token=([a-f0-9]+)/)
  if (queryMatch && !accessToken) {
    accessToken = queryMatch[1]
    // 保留其他 query 参数
    const parts = url.split('?')
    const params = new URLSearchParams(parts[1] || '')
    params.delete('token')
    const remainingQuery = params.toString()
    cleanUrl = parts[0] + (remainingQuery ? '?' + remainingQuery : '')
  }
  
  // 3. 检查 cookie
  const cookies = req.headers.cookie?.split(';').map(c => c.trim()) || []
  const cookieToken = cookies.find(c => c.startsWith('session='))?.split('=')[1]
  if (cookieToken && !accessToken) {
    accessToken = cookieToken
  }

  // 4. 统一鉴权：接受 dsh 的会话 cookie（iframe /wb/ 场景，同站）
  if (!accessToken) {
    const dshCookie = cookies.find(c => c.startsWith('dsh-auth-'))
    if (dshCookie && (await verifyDshSession(dshCookie))) {
      accessToken = 'dsh-session'
    }
  }
  
  // ============== 登录页面 ==============
  if (cleanUrl === '/' && !accessToken) {
    // 返回登录页面
    const loginPage = `
<!DOCTYPE html>
<html>
<head>
  <title>Harness Dashboard - Login</title>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #1a1a2e; color: white; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
    .login-box { background: #16213e; padding: 40px; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.3); max-width: 400px; }
    h1 { margin: 0 0 20px; font-size: 24px; }
    input { width: 100%; padding: 12px; border: 1px solid #0f3460; border-radius: 6px; background: #0f3460; color: white; font-size: 14px; margin: 10px 0; }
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
  </script>
</body>
</html>`
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(loginPage)
    return
  }
  
  // 验证访问权限
  if (accessToken && !validateAccess(accessToken)) {
    // 2026-10-26：失效 token 不再返回裸 401（用户保存的 URL 会永久卡死、无处输入 token）。
    // 清掉失效 cookie 后回到登录页，登录成功即拿到新 URL。服务重启不再导致此问题（token 已持久化）。
    res.writeHead(302, {
      Location: '/',
      'Set-Cookie': 'session=; Path=/; Max-Age=0',
    })
    res.end()
    return
  }
  
  // ============== 认证 API ==============
  if (cleanUrl === '/api/auth/login' && req.method === 'POST') {
    const { token } = JSON.parse(body)
    if (validateAccess(token)) {
      const sessionToken = generateSessionToken()
      // 2026-10-08 修复：登录同时设置 session cookie（HttpOnly），使无 hash URL 下的
      // 同源 API 请求（fetch credentials:'include' 自动带 cookie）也能通过认证。
      // 根治「Dashboard 切 plan → sendModeCommand 打无 hash /api → 302 → 静默失败 → 回退 qa」
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': `session=${sessionToken}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax`,
      })
      res.end(JSON.stringify({ success: true, sessionToken }))
    } else {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: false, error: 'Token 无效' }))
    }
    return
  }
  
  // 生成动态 Session Token（需要固定 Token 认证）
  if (cleanUrl === '/api/auth/generate' && req.method === 'POST') {
    // 检查 Authorization header
    const authHeader = req.headers.authorization?.replace('Bearer ', '')
    if (authHeader === ACCESS_HASH) {
      const sessionToken = generateSessionToken()
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: true, sessionToken, expiresAt: Date.now() + 86400000 }))
    } else {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: false, error: '需要固定 Token 认证' }))
    }
    return
  }
  
  // 桌宠前端模块（client.js 由本服务直出，避免被 SPA fallback 成 HTML）
  if (cleanUrl === '/client.js' || cleanUrl.includes('client.js')) console.log('[pet] route hit, cleanUrl=' + cleanUrl);
  if (cleanUrl === '/client.js') {
    try {
      const js = readFileSync('/root/apps/dsh-pet/node_modules/dsh-pet/lib/client.js')
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(js)
    } catch (e) {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('client.js not found')
    }
    return
  }

  // ============== 插件管理 API ==============
  if (cleanUrl === '/api/plugins' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ plugins: await listPlugins() }))
    return
  }

  {
    const mToggle = cleanUrl.match(/^\/api\/plugins\/([\w.-]+)\/toggle$/)
    if (mToggle && req.method === 'POST') {
      let enabled = true
      try { const b = JSON.parse(body || '{}'); if (typeof b.enabled === 'boolean') enabled = b.enabled } catch {}
      const r = await setPluginEnabled(mToggle[1], enabled)
      res.writeHead(r.ok ? 200 : 400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(r))
      return
    }
  }

  // ============== 桌宠 API ==============
  if (cleanUrl === '/api/pet/config' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ...readPetConfig(), serviceAlive: await petServiceAlive() }))
    return
  }

  if (cleanUrl === '/api/pet/config' && req.method === 'POST') {
    try {
      const incoming = JSON.parse(body || '{}')
      const cfg = { ...readPetConfig() }
      if (typeof incoming.enabled === 'boolean') cfg.enabled = incoming.enabled
      if (typeof incoming.corner === 'string') cfg.corner = incoming.corner
      if (Number.isFinite(incoming.size)) cfg.size = Math.max(160, Math.min(900, Math.round(incoming.size)))
      writePetConfig(cfg)
      let started = false
      if (cfg.enabled) started = await ensurePetService()
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, ...cfg, serviceAlive: started || await petServiceAlive() }))
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: String(e?.message || e) }))
    }
    return
  }

  // 桌宠素材/接口反代（同源，避免 CORS）
  if (cleanUrl.startsWith('/dsh-pet-7340/')) {
    const search = new URL(req.url, 'http://x').search || ''
    const target = PET_SERVICE_URL + (cleanUrl.includes('?') ? cleanUrl : cleanUrl + search)
    // 插件的 chat/whisper 要求 x-dsh-pet-token（43 位本机令牌，浏览器侧拿不到）→ 由反代注入
    const petToken = (() => {
      try { return JSON.parse(readFileSync(join(process.env.HOME || '/root', '.dsh', 'dsh-pet', 'standalone-runtime.json'), 'utf8')).token || '' }
      catch { return '' }
    })()
    const doProxy = async () => fetch(target, {
      method: req.method,
      headers: {
        'content-type': req.headers['content-type'] || 'application/json',
        ...(petToken ? { 'x-dsh-pet-token': petToken } : {}),
      },
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : (body || undefined),
    })
    try {
      let up
      try { up = await doProxy() }
      catch { await ensurePetService(); up = await doProxy() }
      const buf = Buffer.from(await up.arrayBuffer())
      res.writeHead(up.status, {
        'Content-Type': up.headers.get('content-type') || 'application/octet-stream',
        'Cache-Control': 'no-store',
      })
      res.end(buf)
    } catch (e) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('pet service unavailable: ' + (e?.message || e))
    }
    return
  }

  // 未认证的请求（静态资源与登录页本身豁免：哈希资源不含数据，且没有它们页面无法渲染）
  const isPublicAsset =
    cleanUrl.startsWith('/assets/') ||
    cleanUrl.startsWith('/favicon') ||
    cleanUrl === '/manifest.json' ||
    cleanUrl === '/robots.txt'
  if (!accessToken && !isPublicAsset) {
    res.writeHead(302, { 'Location': '/' })
    res.end()
    return
  }
  
  // ============== 已认证的请求 ==============
  
  // API
  const apiUrl = cleanUrl.startsWith('/api/') ? cleanUrl : url
  if (apiUrl.startsWith('/api/')) {
    if (await handleAPI(apiUrl, res, req, body)) return
    
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Not found' }))
    return
  }
  
  // Static files
  let filePath = join(DIST_DIR, cleanUrl === '/' ? 'index.html' : cleanUrl)
  
  if (!existsSync(filePath)) {
    // 2026-10-26：/assets/ 下缺失的哈希资源直接 404。
    // 原实现回退 index.html → 缓存了旧入口的浏览器会把 HTML 当 JS 加载（MIME=text/html）→ 白屏。
    if (cleanUrl.startsWith('/assets/')) {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('Not found')
      return
    }
    filePath = join(DIST_DIR, 'index.html')
  }
  
  const ext = extname(filePath)
  const mime = MIME_TYPES[ext] || 'application/octet-stream'

  // 缓存策略：入口不缓存（避免旧 index.html 引用已删除的哈希资源），哈希资源长缓存
  if (filePath.endsWith('index.html')) {
    res.setHeader('Cache-Control', 'no-store')
  } else if (cleanUrl.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  }
  
  // 设置 session cookie
  res.setHeader('Set-Cookie', [
    `session=${accessToken}; Path=/; Max-Age=86400; SameSite=Lax`
  ])
  
  try {
    const content = readFileSync(filePath)
    res.writeHead(200, { 'Content-Type': mime })
    res.end(content)
  } catch {
    res.writeHead(404)
    res.end('Not found')
  }
})

// 启动服务器并连接 Gateway
server.listen(PORT, '0.0.0.0', async () => {
  console.log(`✅ Harness Dashboard running at http://0.0.0.0:${PORT}`)
  console.log(`   公网地址: http://124.223.47.157:${PORT}`)
  console.log(`   访问路径: http://124.223.47.157:${PORT}/${ACCESS_HASH}/`)
  console.log(``)
  console.log(`   访问 Token: ${ACCESS_HASH}`)
  console.log(`   WebSocket: ws://124.223.47.157:${PORT}/ws?token=<session-token>`)
  console.log(``)
  
  // 初始化 WebSocket、缓存和连接 Gateway
  await initGatewayClient()
  
  if (gatewayClient?.getState() === 'connected') {
    console.log('   ✅ Gateway WebSocket 已连接')
    console.log('   ✅ 实时消息推送已启用')
  } else {
    console.log('   ⚠️  Gateway 连接失败，消息发送功能暂不可用')
  }
})