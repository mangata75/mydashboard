/**
 * 配置管理模块
 * 管理全局配置，包括 LLM API、数据库路径、端口等
 */

import { existsSync, mkdirSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..', '..');
const DATA_DIR = join(ROOT_DIR, 'data');

// 确保数据目录存在
if (!existsSync(DATA_DIR)) {
  mkdirSync(DATA_DIR, { recursive: true });
}

export const config = {
  // 服务器配置
  port: process.env.PORT || 3210,
  host: process.env.HOST || '127.0.0.1',

  // 数据库配置（WORKBENCH_DB_PATH 可覆盖，测试/多实例用）
  db: {
    path: process.env.WORKBENCH_DB_PATH || join(DATA_DIR, 'workbench.db'),
  },

  // LLM 配置 (OpenAI 兼容)
  llm: {
    apiBase: process.env.LLM_API_BASE || 'https://api.openai.com/v1',
    apiKey: process.env.LLM_API_KEY || '',
    model: process.env.LLM_MODEL || 'gpt-4o',
    temperature: 0.7,
    maxTokens: 4096,
  },

  // 网关配置
  gateway: {
    enablePromptEnhancement: true,
    enableExpertRouting: true,
    enableKnowledgeRetrieval: true,
    enableMemoryInjection: true,
    maxHistoryMessages: 20,
    // v2 P3：专家路由三策略（显式配置；keywords 为默认，零行为变化）
    routing: {
      strategy: process.env.WORKBENCH_ROUTING_STRATEGY || 'keywords',  // keywords | embedding | llm
      embeddingModel: 'text-embedding-3-small',
      embeddingThreshold: 0.30,
    },
  },

  // 知识库配置
  knowledge: {
    chunkSize: 500,          // 文本分块大小（字符）
    chunkOverlap: 100,       // 分块重叠大小
    maxRetrievalResults: 5,  // 检索返回的最大结果数
    minRelevanceScore: 0.15, // 最小相关度分数
  },

  // 路径
  paths: {
    root: ROOT_DIR,
    data: DATA_DIR,
    public: join(ROOT_DIR, 'public'),
  },
};

/**
 * 动态更新配置
 */
export function updateConfig(updates) {
  Object.assign(config, updates);
}

// ========== OpenClaw LLM 配置联动（2026-09-09，单一事实源） ==========
// OpenClaw 的 LLM 配置 = /root/.openclaw/openclaw.json：
//   agents.defaults.model.primary = "provider/model-id"（如 "arkcode/deepseek-v4-flash"）
//   agents.defaults.model.fallbacks = ["provider/model-id", ...]（如 ["deepseek/deepseek-v4-flash"]）
//   models.providers[provider] = { baseUrl, apiKey, api, models }
// 联动语义：webai 每次 LLM 调用动态读取 OpenClaw 当前 primary + fallback 列表，
//           OpenClaw 换配置 → webai 下一次调用即跟随，零重启。读失败回退 env/默认。

const OPENCLAW_CONFIG_PATH = process.env.OPENCLAW_CONFIG_PATH || '/root/.openclaw/openclaw.json';

/**
 * 从 OpenClaw 配置读取 LLM 配置（primary + fallbacks）
 * @returns {{apiBase:string, apiKey:string, model:string, fallbacks:Array<{apiBase,apiKey,model}>}|null}
 */
export function readOpenClawLLMConfig() {
  try {
    if (!existsSync(OPENCLAW_CONFIG_PATH)) return null;
    const oc = JSON.parse(readFileSync(OPENCLAW_CONFIG_PATH, 'utf8'));
    const modelCfg = oc?.agents?.defaults?.model;
    const providers = oc?.models?.providers || {};
    if (!modelCfg?.primary) return null;

    const [pProvider, pModel] = String(modelCfg.primary).split('/');
    const primary = providers[pProvider];
    if (!primary?.baseUrl || !primary?.apiKey) return null;

    const llm = {
      apiBase: primary.baseUrl,
      apiKey: primary.apiKey,
      model: pModel || 'default',
    };

    const fallbacks = [];
    for (const fb of modelCfg.fallbacks || []) {
      const [fProvider, fModel] = String(fb).split('/');
      const fp = providers[fProvider];
      if (fp?.baseUrl && fp?.apiKey) {
        fallbacks.push({ apiBase: fp.baseUrl, apiKey: fp.apiKey, model: fModel || 'default' });
      }
    }

    return { ...llm, fallbacks };
  } catch (e) {
    console.warn('[config] 读取 OpenClaw 配置失败，回退 env/默认:', e.message);
    return null;
  }
}

/**
 * 获取 LLM 配置（联动优先：OpenClaw 单一事实源 > env/默认）
 */
export function getLLMConfig(overrides = {}) {
  const oc = readOpenClawLLMConfig();
  if (oc) {
    return {
      apiBase: oc.apiBase,
      apiKey: oc.apiKey,
      model: overrides.model || oc.model,
      temperature: overrides.temperature ?? config.llm.temperature,
      maxTokens: overrides.maxTokens ?? config.llm.maxTokens,
      fallbacks: oc.fallbacks || [],
    };
  }
  return {
    ...config.llm,
    ...overrides,
    fallbacks: [],
  };
}
