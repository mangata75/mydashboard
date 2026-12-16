/**
 * pluginStore — dashboard 插件注册表与生命周期
 *
 * 目前登记 1 个真实插件：dsh-pet（桌面宠物）。
 * 约定：
 *   enable  = 拉起 standalone 服务（宠物前端才会被 PetHost 加载）
 *   disable = 调 standalone 的 /shutdown 真停服务
 *   uninstall = 停服务 + 删除安装目录 + 注册表标记 installed:false（不可逆）
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { spawn, execSync } from 'child_process'

const DATA_DIR = '/root/projects/harness-dashboard/data'
const REGISTRY_FILE = join(DATA_DIR, 'plugins.json')
const PET_DIR = '/root/apps/dsh-pet'
const PET_SCRIPT = join(PET_DIR, 'node_modules/dsh-pet/lib/standalone.js')
const PET_URL = 'http://127.0.0.1:3100'
const PET_LOG = join(DATA_DIR, 'pet.log')

const DEFAULT_REGISTRY = [
  {
    id: 'dsh-pet',
    name: '桌宠 dsh-pet',
    description: '蓝色大肥鱼桌面宠物：浮在界面右下角，会呼吸、打盹、被拖拽甩飞；接入后不影响任何操作。',
    enabled: false,
    installed: true,
    installPath: PET_DIR,
    port: 3100,
  },
]

function ensureDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
}

export function readRegistry() {
  ensureDir()
  try {
    if (!existsSync(REGISTRY_FILE)) return [...DEFAULT_REGISTRY]
    const list = JSON.parse(readFileSync(REGISTRY_FILE, 'utf-8'))
    if (!Array.isArray(list) || !list.length) return [...DEFAULT_REGISTRY]
    return list
  } catch {
    return [...DEFAULT_REGISTRY]
  }
}

function writeRegistry(list) {
  ensureDir()
  writeFileSync(REGISTRY_FILE, JSON.stringify(list, null, 2))
}

function installedVersion(dir) {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'node_modules/dsh-pet/package.json'), 'utf-8'))
    return pkg.version || null
  } catch {
    return null
  }
}

export async function serviceAlive() {
  try {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 900)
    const r = await fetch(`${PET_URL}/dsh-pet-7340/state`, { signal: ctl.signal }).finally(() => clearTimeout(t))
    return r.ok
  } catch {
    return false
  }
}

async function startService() {
  if (await serviceAlive()) return true
  if (!existsSync(PET_SCRIPT)) return false
  ensureDir()
  try {
    const { openSync } = await import('fs')
    const fd = openSync(PET_LOG, 'a')
    // 用当前 node 绝对路径执行脚本：直接跑 .bin 会因 PATH 里没有 node 而报 /usr/bin/env: node
    const nodeBin = process.execPath
    const child = spawn(nodeBin, [PET_SCRIPT, '--port', '3100'], {
      detached: true,
      stdio: ['ignore', fd, fd],
      env: { ...process.env, PATH: `${nodeBin.replace(/\/node$/, '')}:${process.env.PATH || ''}` },
    })
    child.unref()
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 500))
      if (await serviceAlive()) return true
    }
    return false
  } catch (e) {
    console.warn('[pluginStore] 启动失败:', e?.message || e)
    return false
  }
}

function pidOnPort(port) {
  try {
    const out = execSync(`ss -ltnp 2>/dev/null | grep ':${port} ' | grep -o 'pid=[0-9]*' | cut -d= -f2 | head -1`, { encoding: 'utf-8' }).trim()
    return out ? Number(out) : null
  } catch { return null }
}

async function stopService() {
  // 1) 优先优雅关闭（部分版本要求菜单令牌，可能 403）
  try { await fetch(`${PET_URL}/shutdown`, { method: 'POST' }) } catch { /* 已停 */ }
  for (let i = 0; i < 4; i++) {
    await new Promise(r => setTimeout(r, 300))
    if (!(await serviceAlive())) return true
  }
  // 2) 兜底：按端口找进程并终止（SIGTERM → SIGKILL）
  const pid = pidOnPort(3100)
  if (pid) {
    try { process.kill(pid, 'SIGTERM') } catch {}
    for (let i = 0; i < 8; i++) {
      await new Promise(r => setTimeout(r, 250))
      if (!(await serviceAlive())) return true
    }
    try { process.kill(pid, 'SIGKILL') } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  return !(await serviceAlive())
}

// 安装状态以磁盘为准（重装后自动识别，不需手工改注册表）
function reconcileInstallState(list) {
  let changed = false
  for (const p of list) {
    if (!p.installPath) continue
    const onDisk = existsSync(join(p.installPath, 'node_modules/dsh-pet/package.json'))
    if (!!p.installed !== onDisk) { p.installed = onDisk; changed = true }
  }
  if (changed) writeRegistry(list)
  return list
}

export async function listPlugins() {
  const list = reconcileInstallState(readRegistry())
  const alive = await serviceAlive()
  return list.map(p => ({
    id: p.id,
    name: p.name,
    description: p.description,
    enabled: !!p.enabled && !!p.installed,
    installed: !!p.installed,
    version: p.installed ? installedVersion(p.installPath) : null,
    running: p.installed && alive,
    canUninstall: !!p.installed && p.id === 'dsh-pet',
  }))
}

export async function setPluginEnabled(id, enabled) {
  const list = readRegistry()
  const item = list.find(p => p.id === id)
  if (!item) return { ok: false, error: '插件不存在' }
  if (!item.installed) return { ok: false, error: '插件未安装' }

  if (id === 'dsh-pet') {
    if (enabled) {
      const ok = await startService()
      if (!ok) return { ok: false, error: '服务启动失败，见 data/pet.log' }
    } else {
      await stopService()
    }
  }
  item.enabled = !!enabled
  writeRegistry(list)
  return { ok: true, enabled: item.enabled, running: await serviceAlive() }
}

export async function uninstallPlugin(id) {
  const list = readRegistry()
  const item = list.find(p => p.id === id)
  if (!item) return { ok: false, error: '插件不存在' }
  if (!item.installed) return { ok: false, error: '插件已经是未安装状态' }
  if (!item.installPath || !item.installPath.startsWith('/root/apps/')) {
    return { ok: false, error: '安装路径不合规，拒绝删除' }
  }

  if (id === 'dsh-pet') await stopService()

  try {
    rmSync(item.installPath, { recursive: true, force: true })
  } catch (e) {
    return { ok: false, error: '删除目录失败: ' + (e?.message || e) }
  }

  item.installed = false
  item.enabled = false
  writeRegistry(list)
  const stillExists = existsSync(item.installPath)
  return { ok: !stillExists, installed: false, removed: !stillExists }
}
