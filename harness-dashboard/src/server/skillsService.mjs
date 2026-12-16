/**
 * skillsService - 技能服务
 *
 * 1. 实时技能列表：通过 Gateway RPC `skills.status` 获取
 *    （与 OpenClaw 自身使用同一数据源，天然实时）
 * 2. 技能全文注入：按 skillKey 读取 SKILL.md 全文，拼入待发送消息
 *
 * 规则：
 * - 单次发送最多注入 MAX_SKILLS_PER_SEND 个技能
 * - 技能列表带 TTL 缓存（默认 60s），可 force 强制刷新
 */

import { readFileSync, existsSync } from 'fs'

// 单次发送最多注入的技能数
export const MAX_SKILLS_PER_SEND = 5

// 技能列表缓存（避免每次请求都打 Gateway）
let cache = { data: null, fetchedAt: 0 }
const CACHE_TTL_MS = 60000

/**
 * 从 Gateway 拉取实时技能列表
 * 过滤 eligible && !disabled && !blockedByAllowlist（即当前 agent 真正可用的技能）
 * @param {object} gatewayClient GatewayClient 实例
 * @param {{force?: boolean}} [opts]
 * @returns {Promise<Array<{skillKey,name,desc,emoji,source,baseDir,filePath}>>}
 */
export async function fetchSkills(gatewayClient, { force = false } = {}) {
  const now = Date.now()
  if (!force && cache.data && now - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.data
  }

  if (!gatewayClient) {
    throw new Error('Gateway 未连接')
  }

  const st = await gatewayClient.request('skills.status', {})
  const skills = (st?.skills || [])
    .filter(s => s.eligible && !s.disabled && !s.blockedByAllowlist)
    .map(s => ({
      skillKey: s.skillKey || s.name,
      name: s.name,
      desc: s.description || '',
      emoji: s.emoji || '📦',
      source: s.source || '',
      baseDir: s.baseDir || '',
      filePath: s.filePath || '',
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

  cache = { data: skills, fetchedAt: now }
  return skills
}

/** 读取某个技能文件全文（filePath 指向 SKILL.md） */
export function readSkillFile(filePath) {
  try {
    if (filePath && existsSync(filePath)) {
      return readFileSync(filePath, 'utf-8')
    }
    return null
  } catch {
    return null
  }
}

/**
 * 按 skillKey 解析技能列表（去重、截断到 MAX_SKILLS_PER_SEND）
 * @param {string[]} skillKeys 前端传入的技能 id
 * @param {Array} skillList fetchSkills 返回的完整列表
 * @returns {{found: Array, missing: string[]}} 匹配到的技能对象 + 未匹配到的 key
 */
export function resolveSkillsByKeys(skillKeys, skillList) {
  const byKey = new Map((skillList || []).map(s => [s.skillKey, s]))
  const seen = new Set()
  const found = []
  const missing = []
  for (const k of (skillKeys || [])) {
    if (typeof k !== 'string' || !k.trim()) continue
    const key = k.trim()
    if (seen.has(key)) continue
    seen.add(key)
    const skill = byKey.get(key)
    if (skill) {
      found.push(skill)
    } else {
      missing.push(key)
    }
    if (found.length >= MAX_SKILLS_PER_SEND) break
  }
  return { found, missing }
}

/**
 * 构造注入技能全文后的消息
 * @param {string} message 用户原始消息
 * @param {Array<{skillKey,name,filePath}>} skills 已解析的技能
 * @returns {{message: string, injected: string[], missing: string[]}}
 */
export function buildInjectedMessage(message, skills) {
  const blocks = []
  const injected = []
  const missing = []

  for (const s of (skills || []).slice(0, MAX_SKILLS_PER_SEND)) {
    const content = readSkillFile(s.filePath)
    if (content && content.trim()) {
      blocks.push(`【技能: ${s.name}】\n${content.trim()}`)
      injected.push(s.skillKey)
    } else {
      missing.push(s.skillKey)
    }
  }

  let finalMessage = message
  if (blocks.length > 0) {
    finalMessage = `${blocks.join('\n\n')}\n\n----- 以下是用户消息 -----\n${message}`
  }

  return { message: finalMessage, injected, missing }
}
