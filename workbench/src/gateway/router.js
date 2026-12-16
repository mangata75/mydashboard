/**
 * 专家路由器 (Expert Router)
 *
 * v2 P3：三策略可选（显式配置，默认 keywords 零行为变化）：
 *   - keywords  现有关键词匹配（默认，小库快、零成本）
 *   - embedding 嵌入相似度（OpenAI 兼容 /embeddings，大库准）
 *   - llm       单次 LLM 路由（语义最准，一次调用成本）
 *
 * Router 是单入口 matching，不思考任务（协调者设计）：
 * embedding / llm 失败一律降级回 keywords 并标记 fallbackReason，不静默换语义。
 */

import { getDB } from '../db/connection.js';
import { config, getLLMConfig } from '../config/index.js';
import { callLLM } from '../llm/client.js';

export const ROUTING_STRATEGIES = ['keywords', 'embedding', 'llm'];

/**
 * 获取所有活跃专家
 */
export function getAllExperts() {
  const db = getDB();
  return db.prepare(`
    SELECT * FROM experts WHERE is_active = 1 ORDER BY name ASC
  `).all();
}

/**
 * 获取指定专家
 */
export function getExpertById(id) {
  const db = getDB();
  return db.prepare('SELECT * FROM experts WHERE id = ?').get(id);
}

/**
 * 意图识别：从用户输入中提取关键词
 *
 * @param {string} userInput - 用户输入
 * @returns {string[]} 提取的关键词
 */
export function extractKeywords(userInput) {
  if (!userInput) return [];

  const text = userInput.toLowerCase();
  const keywords = new Set();

  // 1. 按空格/标点分词，同时在中文-英文边界插入分隔
  const splitText = text.replace(/([\u4e00-\u9fa5])([a-z0-9])/g, '$1 $2')
                         .replace(/([a-z0-9])([\u4e00-\u9fa5])/g, '$1 $2');
  const words = splitText.split(/[\s,，。、!?！？;；:：""''""'()（）【】\[\]{}]+/);

  // 2. 过滤停用词（中英文）
  const stopWords = new Set([
    '的', '了', '是', '在', '我', '你', '他', '她', '它', '们', '和', '与', '或',
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'i', 'you', 'he', 'she',
    'it', 'we', 'they', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    '', '这', '那', '有', '没', '不', '也', '都', '就', '还', '会', '能', '可以',
    '帮', '帮我', '请', '一下', '什么', '怎么', '为什么', '哪里', '哪个',
    'how', 'what', 'why', 'where', 'which', 'who', 'when', 'do', 'does',
  ]);

  for (const word of words) {
    const w = word.trim();
    if (w.length > 0 && !stopWords.has(w)) {
      keywords.add(w);
    }
  }

  // 3. 中文连续词组检测（简单n-gram）
  // 对于中文，尝试2-gram和3-gram
  const chineseText = text.replace(/[^\u4e00-\u9fa5]/g, '');
  for (let n = 2; n <= 3; n++) {
    for (let i = 0; i <= chineseText.length - n; i++) {
      const gram = chineseText.substring(i, i + n);
      if (gram.length === n && !stopWords.has(gram)) {
        keywords.add(gram);
      }
    }
  }

  return Array.from(keywords);
}

/**
 * 计算专家匹配分数
 *
 * @param {string[]} userKeywords - 用户输入提取的关键词
 * @param {object} expert - 专家对象
 * @returns {{score: number, matchedKeywords: string[]}}
 */
export function calculateMatchScore(userKeywords, expert) {
  const expertKeywords = expert.keywords ? JSON.parse(expert.keywords) : [];
  if (expertKeywords.length === 0) return { score: 0, matchedKeywords: [] };

  const matchedKeywords = [];
  let score = 0;

  for (const ek of expertKeywords) {
    for (const uk of userKeywords) {
      // 精确匹配
      if (uk === ek.toLowerCase()) {
        score += 2.0;
        matchedKeywords.push(ek);
        break;
      }
      // 包含匹配
      if (uk.includes(ek.toLowerCase()) || ek.toLowerCase().includes(uk)) {
        score += 1.0;
        matchedKeywords.push(ek);
        break;
      }
    }
  }

  // 归一化分数
  const normalizedScore = expertKeywords.length > 0
    ? score / expertKeywords.length
    : 0;

  return { score: normalizedScore, matchedKeywords };
}

/**
 * 专家路由：为用户输入匹配最佳专家
 *
 * @param {string} userInput - 用户输入
 * @param {string|null} forcedExpertId - 强制指定的专家ID
 * @param {object} [options]
 * @param {string} [options.strategy] - 路由策略覆盖（keywords | embedding | llm；缺省用配置）
 * @returns {Promise<{expert: object|null, score: number, matchedKeywords: string[], alternatives: Array, strategy: string, fallbackReason?: string}>}
 */
export async function routeExpert(userInput, forcedExpertId = null, options = {}) {
  // 如果强制指定了专家，直接返回
  if (forcedExpertId) {
    const expert = getExpertById(forcedExpertId);
    if (expert) {
      return {
        expert,
        score: 1.0,
        matchedKeywords: [],
        alternatives: [],
        forced: true,
        strategy: 'forced',
      };
    }
  }

  const strategy = ROUTING_STRATEGIES.includes(options.strategy)
    ? options.strategy
    : (config.gateway?.routing?.strategy || 'keywords');

  if (strategy === 'embedding') {
    const r = await _routeEmbedding(userInput);
    if (r) return { ...r, strategy: 'embedding', forced: false };
    const fb = _routeKeywords(userInput);
    return { ...fb, strategy: 'embedding', fallbackReason: '嵌入服务不可用，降级 keywords', forced: false };
  }

  if (strategy === 'llm') {
    const r = await _routeLlm(userInput);
    if (r) return { ...r, strategy: 'llm', forced: false };
    const fb = _routeKeywords(userInput);
    return { ...fb, strategy: 'llm', fallbackReason: 'LLM 路由失败，降级 keywords', forced: false };
  }

  return { ..._routeKeywords(userInput), strategy: 'keywords', forced: false };
}

// ========== 策略一：keywords（原有逻辑，默认） ==========

function _routeKeywords(userInput) {
  const experts = getAllExperts();
  const userKeywords = extractKeywords(userInput);

  // 排除默认通用助手，单独处理
  const defaultExpert = experts.find(e => e.id === 'default-assistant');
  const specializedExperts = experts.filter(e => e.id !== 'default-assistant');

  // 为每个专家计算匹配分数
  const scoredExperts = specializedExperts.map(expert => {
    const { score, matchedKeywords } = calculateMatchScore(userKeywords, expert);
    return { expert, score, matchedKeywords };
  });

  // 按分数排序
  scoredExperts.sort((a, b) => b.score - a.score);

  const bestMatch = scoredExperts[0];
  const threshold = 0.05; // 最低匹配阈值（关键词数越多分数越分散，阈值不宜太高）

  if (bestMatch && bestMatch.score >= threshold) {
    return {
      expert: bestMatch.expert,
      score: bestMatch.score,
      matchedKeywords: bestMatch.matchedKeywords,
      alternatives: scoredExperts.slice(1, 4).map(s => ({
        expert: s.expert,
        score: s.score,
        matchedKeywords: s.matchedKeywords,
      })),
      forced: false,
    };
  }

  // 未匹配到专业专家，返回默认助手
  return {
    expert: defaultExpert || null,
    score: 0,
    matchedKeywords: [],
    alternatives: scoredExperts.slice(0, 3).map(s => ({
      expert: s.expert,
      score: s.score,
      matchedKeywords: s.matchedKeywords,
    })),
    forced: false,
  };
}

// ========== 策略二：embedding（嵌入相似度） ==========

/**
 * 用 OpenAI 兼容 /embeddings 端点对输入与专家画像（名称+描述+关键词）算余弦相似度。
 * 服务不可用 / 未配置 → 返回 null（上层降级 keywords）。
 */
async function _routeEmbedding(userInput) {
  const llmConfig = getLLMConfig({});
  if (!llmConfig.apiKey) return null;   // 模拟模式没有 embeddings，直接降级

  const experts = getAllExperts();
  const specialized = experts.filter(e => e.id !== 'default-assistant');
  const defaultExpert = experts.find(e => e.id === 'default-assistant');
  if (specialized.length === 0) return {
    expert: defaultExpert || null, score: 0, matchedKeywords: [], alternatives: [], forced: false,
  };

  const embeddingModel = config.gateway?.routing?.embeddingModel || 'text-embedding-3-small';
  const texts = [userInput, ...specialized.map(e =>
    [e.name, e.description, ...(e.keywords ? JSON.parse(e.keywords) : [])].filter(Boolean).join(' ')
  )];

  let vectors;
  try {
    const res = await fetch(`${llmConfig.apiBase}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${llmConfig.apiKey}`,
      },
      body: JSON.stringify({ model: embeddingModel, input: texts }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    vectors = data.data?.sort((a, b) => a.index - b.index).map(d => d.embedding);
    if (!vectors || vectors.length !== texts.length) return null;
  } catch {
    return null;
  }

  const inputVec = vectors[0];
  const scored = specialized.map((expert, i) => ({
    expert,
    score: _cosine(inputVec, vectors[i + 1]),
    matchedKeywords: [],
  }));
  scored.sort((a, b) => b.score - a.score);

  const threshold = config.gateway?.routing?.embeddingThreshold ?? 0.30;
  const best = scored[0];
  if (best && best.score >= threshold) {
    return {
      expert: best.expert,
      score: best.score,
      matchedKeywords: [],
      alternatives: scored.slice(1, 4).map(s => ({ expert: s.expert, score: s.score, matchedKeywords: [] })),
      forced: false,
    };
  }
  return {
    expert: defaultExpert || null,
    score: 0,
    matchedKeywords: [],
    alternatives: scored.slice(0, 3).map(s => ({ expert: s.expert, score: s.score, matchedKeywords: [] })),
    forced: false,
  };
}

function _cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return (na && nb) ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

// ========== 策略三：llm（单次 LLM 路由） ==========

/**
 * 单次 LLM 调用从专家清单里选人。Router 不思考任务——只做匹配，
 * 提示词强制"只输出 JSON {expertId, reason}"。
 * 解析失败 / 选了不存在的专家 → 返回 null（上层降级 keywords）。
 */
async function _routeLlm(userInput) {
  const experts = getAllExperts();
  const specialized = experts.filter(e => e.id !== 'default-assistant');
  const defaultExpert = experts.find(e => e.id === 'default-assistant');
  if (specialized.length === 0) return {
    expert: defaultExpert || null, score: 0, matchedKeywords: [], alternatives: [], forced: false,
  };

  const roster = specialized.map(e => ({
    id: e.id, name: e.name, domain: e.domain,
    description: e.description,
    keywords: e.keywords ? JSON.parse(e.keywords) : [],
  }));

  let content;
  try {
    const llm = await callLLM({
      messages: [
        {
          role: 'system',
          content: '你是专家路由器。只做匹配，不思考任务本身。从候选专家中选出最适合处理用户输入的一个。只输出 JSON：{"expertId": "...", "reason": "..."}，不输出其他任何内容。如果没有合适的专家，输出 {"expertId": null}。',
        },
        {
          role: 'user',
          content: `候选专家：\n${JSON.stringify(roster, null, 2)}\n\n用户输入：${userInput}`,
        },
      ],
      temperature: 0,
    });
    content = llm.content;
  } catch {
    return null;
  }

  try {
    const fence = content.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
    const parsed = JSON.parse(fence ? fence[1] : content.trim());
    const chosen = specialized.find(e => e.id === parsed.expertId);
    if (chosen) {
      return {
        expert: chosen,
        score: 1.0,
        matchedKeywords: [],
        alternatives: [],
        forced: false,
        reason: parsed.reason || null,
      };
    }
    if (parsed.expertId === null) {
      return {
        expert: defaultExpert || null,
        score: 0,
        matchedKeywords: [],
        alternatives: [],
        forced: false,
        reason: parsed.reason || null,
      };
    }
    return null;   // 选了不存在的专家 → 降级
  } catch {
    return null;
  }
}
