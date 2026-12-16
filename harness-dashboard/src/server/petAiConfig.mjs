// 桌宠对话的 AI 配置（变量化：全部从 agent 配置派生，不写死第二套凭据）
// 来源：/root/.openclaw/openclaw.json → models.providers.{arkcode,deepseek}
// 产物：~/.dsh/dsh-pet/standalone-ai.json（插件自己读的那份，权限 600）
// 候选顺序：arkcode（主 agent 通道）→ deepseek（备用）。启动时各探一次，取第一个可用的写进去；
// 全部不可用时仍写首选，等配额恢复后自动生效（无需改代码）。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const AGENT_CONFIG = '/root/.openclaw/openclaw.json'
const PET_HOME = join(homedir(), '.dsh', 'dsh-pet')
const PET_AI_FILE = join(PET_HOME, 'standalone-ai.json')

// provider → 该通道首选模型（与 agent 实际的默认模型保持同源）
const MODEL_BY_PROVIDER = {
  arkcode: 'deepseek-v4-1-flash-261017',
  deepseek: 'deepseek-chat',
}

function readAgentProviders() {
  try {
    const c = JSON.parse(readFileSync(AGENT_CONFIG, 'utf8'))
    return c?.models?.providers ?? {}
  } catch { return {} }
}

export function candidates() {
  const providers = readAgentProviders()
  const out = []
  for (const [name, model] of Object.entries(MODEL_BY_PROVIDER)) {
    const p = providers[name]
    if (!p?.baseUrl || !p?.apiKey) continue
    out.push({ name, baseUrl: String(p.baseUrl).replace(/\/+$/, ''), model, apiKey: p.apiKey })
  }
  return out
}

async function probe(c, timeoutMs = 12000) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetch(c.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.apiKey },
      body: JSON.stringify({ model: c.model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 8 }),
      signal: ctl.signal,
    })
    if (r.ok) return { ok: true }
    const text = await r.text().catch(() => '')
    return { ok: false, status: r.status, error: text.slice(0, 160) }
  } catch (e) {
    return { ok: false, status: 0, error: String(e?.message || e).slice(0, 160) }
  } finally { clearTimeout(t) }
}

function writeSettings(c) {
  if (!existsSync(PET_HOME)) mkdirSync(PET_HOME, { recursive: true, mode: 0o700 })
  const settings = {
    protocol: 'openai-compatible',
    baseUrl: c.baseUrl,
    model: c.model,
    enabled: true,
    automaticWhispers: false,
    whisperIntervalSec: 300,
    maxTokens: 1024,
    timeoutMs: 30000,
    apiKey: c.apiKey,
  }
  writeFileSync(PET_AI_FILE, JSON.stringify(settings, null, 2), { mode: 0o600 })
  return settings
}

/** 探测候选通道，把第一个可用的写进插件配置；返回选中的通道与探测明细 */
export async function syncPetAi() {
  const list = candidates()
  if (!list.length) return { ok: false, error: 'agent 配置里没有可用 provider', tried: [] }
  const tried = []
  for (const c of list) {
    const r = await probe(c)
    tried.push({ provider: c.name, model: c.model, ...r })
    if (r.ok) { writeSettings(c); return { ok: true, provider: c.name, model: c.model, tried } }
  }
  writeSettings(list[0])
  return { ok: false, provider: list[0].name, model: list[0].model, error: '全部通道当前不可用，已写首选等恢复', tried }
}
