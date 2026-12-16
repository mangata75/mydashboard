// agent.js — DSL agent() 原语实现（复刻）
// 语义：agent(prompt, {label, phase, model}) → 返回 LLM 文本
// model: "lite" 是模型档位（WorkBuddy 用便宜/快模型跑子任务）
//
// 对接模式：
//   1. mock 模式（默认）— 返回预置响应（按 label/schema 匹配），用于验证 DSL 管线
//   2. 真实 LLM 模式 — 对接火山 Ark DeepSeek V4（环境变量注入）

import { createRequire } from 'module'

const require = createRequire(import.meta.url)

// mock 响应表（按 agent label 前缀匹配）— 验证用
const MOCK_RESPONSES = {
  scope: () =>
    JSON.stringify({
      question: 'What is the state of LLM agent orchestration frameworks in 2026?',
      summary: 'Research into agent orchestration landscape.',
      angles: [
        { label: 'broad', query: 'LLM agent orchestration frameworks overview 2026', rationale: 'general landscape' },
        { label: 'academic', query: 'agent orchestration academic survey 2026', rationale: 'research papers' },
        { label: 'recent', query: 'AI agent framework news 2026', rationale: 'latest developments' },
        { label: 'contrarian', query: 'agent orchestration criticism limitations', rationale: 'skeptical view' },
        { label: 'practitioner', query: 'agent orchestration production implementation', rationale: 'hands-on' },
      ],
    }),
  'search:': () =>
    JSON.stringify({
      results: [
        { url: 'https://example.com/agent-frameworks', title: 'Agent Frameworks 2026', snippet: 'Overview', relevance: 'high' },
        { url: 'https://example.com/framework-benchmarks', title: 'Benchmarks', snippet: 'Comparison', relevance: 'medium' },
        { url: 'https://example.com/agent-critique', title: 'Critique', snippet: 'Limitations', relevance: 'medium' },
        { url: 'https://example.com/production-agents', title: 'Production', snippet: 'Practice', relevance: 'low' },
      ],
    }),
  'fetch:': () =>
    JSON.stringify({
      sourceQuality: 'secondary',
      publishDate: '2026-03-01',
      claims: [
        { claim: 'Agent orchestration frameworks matured significantly in 2026', quote: 'The ecosystem consolidated around a few major frameworks.', importance: 'central' },
        { claim: 'Production adoption grew', quote: 'Enterprise adoption tripled year over year.', importance: 'supporting' },
      ],
    }),
  'v0:': () => JSON.stringify({ refuted: false, evidence: 'Supported by multiple sources.', confidence: 'high', counterSource: '' }),
  'v1:': () => JSON.stringify({ refuted: false, evidence: 'Quote directly supports claim.', confidence: 'medium', counterSource: '' }),
  'v2:': () => JSON.stringify({ refuted: false, evidence: 'No contradicting evidence found.', confidence: 'high', counterSource: '' }),
  synthesize: () =>
    JSON.stringify({
      summary: 'Agent orchestration frameworks have matured with significant production adoption in 2026.',
      findings: [
        { claim: 'The ecosystem consolidated around major frameworks', confidence: 'high', sources: ['https://example.com/agent-frameworks'], evidence: 'Multiple sources confirm consolidation.', vote: '3-0' },
        { claim: 'Production adoption tripled', confidence: 'medium', sources: ['https://example.com/production-agents'], evidence: 'Enterprise reporting indicates growth.', vote: '3-0' },
      ],
      caveats: 'Sources are secondary quality; primary data limited.',
      openQuestions: ['Which framework dominates enterprise?'],
    }),
}

function pickMock(label) {
  if (!label) return null
  for (const [prefix, fn] of Object.entries(MOCK_RESPONSES)) {
    if (label.startsWith(prefix)) return fn()
  }
  return null
}

/**
 * agent() — 执行一次模型调用
 * @param {string} prompt
 * @param {{label?: string, phase?: string, model?: string}} opts
 * @returns {Promise<string>} 模型文本输出
 */
export async function agent(prompt, opts = {}) {
  const { label = 'unnamed', phase = '', model = 'lite' } = opts
  const useMock = process.env.WF_MOCK !== 'off'
  const mockResp = useMock ? pickMock(label) : null

  if (mockResp !== null) {
    return mockResp
  }

  // 真实 LLM 模式：火山 Ark DeepSeek V4
  // 环境变量：ARK_API_KEY / ARK_ENDPOINT（或直接 DEEPSEEK_API_KEY）
  const apiKey = process.env.ARK_API_KEY || process.env.DEEPSEEK_API_KEY
  if (!apiKey) {
    throw new Error(`agent("${label}"): 未配置 LLM 密钥。设置 ARK_API_KEY 或 WF_MOCK=off + DEEPSEEK_API_KEY`)
  }

  const endpoint = process.env.ARK_ENDPOINT || 'https://ark.cn-beijing.volces.com/api/coding/v3/chat/completions'
  const modelName = process.env.ARK_MODEL || 'deepseek-v4-flash'

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: modelName,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
      max_tokens: 2000,
    }),
  })
  if (!resp.ok) throw new Error(`agent("${label}"): HTTP ${resp.status} ${await resp.text()}`)
  const data = await resp.json()
  return data.choices?.[0]?.message?.content ?? ''
}
