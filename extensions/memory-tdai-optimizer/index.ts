/**
 * memory-tdai-optimizer: 统一记忆检索插件
 * 
 * 功能：
 * - QA pairs 向量检索（使用 sqlite-vec）
 * - L1 记忆向量检索（使用 sqlite-vec）
 * - 关键词 fallback 检索
 * - cron 过滤 + 时间衰减 + RRF 融合
 */

import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";
import fs from "node:fs/promises";
import fsSync from "node:fs"; // 同步 API（P0-1: 读取 openclaw.json 配置用，fs/promises 无同步方法）
import path from "node:path";

// ============================
// 时间关键词直读模块
// ============================

/**
 * 时间表达式映射表
 * 返回 [startTime, endTime] 或 null（如果不匹配）
 */
function parseTimeExpression(query: string): { date: Date; windowHours: number; keyword: string } | null {
  const now = new Date();
  const lower = query.toLowerCase();
  
  // 时间关键词匹配（按优先级排序，越具体的越先匹配）
  const patterns: Array<{ pattern: RegExp | string; calc: () => { date: Date; windowHours: number } }> = [
    // 凌晨
    {
      pattern: "凌晨",
      calc: () => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        return { date: d, windowHours: 6 }; // 00:00-06:00
      }
    },
    // 早上/上午
    {
      pattern: /早上|上午/,
      calc: () => {
        const d = new Date();
        d.setHours(6, 0, 0, 0);
        return { date: d, windowHours: 6 }; // 06:00-12:00
      }
    },
    // 下午
    {
      pattern: "下午",
      calc: () => {
        const d = new Date();
        d.setHours(12, 0, 0, 0);
        return { date: d, windowHours: 6 }; // 12:00-18:00
      }
    },
    // 晚上/今晚
    {
      pattern: /晚上|今晚/,
      calc: () => {
        const d = new Date();
        d.setHours(18, 0, 0, 0);
        return { date: d, windowHours: 6 }; // 18:00-24:00
      }
    },
    // 昨天
    {
      pattern: "昨天",
      calc: () => {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        d.setHours(0, 0, 0, 0);
        return { date: d, windowHours: 24 };
      }
    },
    // 前天
    {
      pattern: "前天",
      calc: () => {
        const d = new Date();
        d.setDate(d.getDate() - 2);
        d.setHours(0, 0, 0, 0);
        return { date: d, windowHours: 24 };
      }
    },
    // 今天
    {
      pattern: /今天|today/,
      calc: () => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        return { date: d, windowHours: 24 };
      }
    },
    // 最近/这几天
    {
      pattern: /最近|这几天|recent/,
      calc: () => {
        const d = new Date();
        d.setDate(d.getDate() - 7);
        d.setHours(0, 0, 0, 0);
        return { date: d, windowHours: 7 * 24 };
      }
    },
    // 上周
    {
      pattern: "上周",
      calc: () => {
        const d = new Date();
        d.setDate(d.getDate() - 7);
        d.setHours(0, 0, 0, 0);
        return { date: d, windowHours: 7 * 24 };
      }
    }
  ];
  
  for (const { pattern, calc } of patterns) {
    const match = typeof pattern === "string" 
      ? query.includes(pattern) || lower.includes(pattern.toLowerCase())
      : pattern.test(query);
    
    if (match) {
      const result = calc();
      const keyword = typeof pattern === "string" ? pattern : pattern.source;
      return { ...result, keyword };
    }
  }
  
  return null;
}

/**
 * 从 memory 文件中提取指定时间窗口的内容
 */
async function extractTimeWindowContent(
  memoryDir: string,
  date: Date,
  windowHours: number,
  keyword: string
): Promise<{ content: string; source: string } | null> {
  // 计算要读取的日期文件（使用本地时区）
  // 注意：toISOString() 使用 UTC，会导致凌晨时段读取前一天的文件
  // 解决方案：手动格式化本地日期
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const dateStr = `${year}-${month}-${day}`; // YYYY-MM-DD (本地时区)
  const memoryFile = path.join(memoryDir, `${dateStr}.md`);
  
  try {
    const fileContent = await fs.readFile(memoryFile, "utf-8");
    
    // 按时间窗口过滤内容
    const startTime = date.getTime();
    const endTime = startTime + windowHours * 3600 * 1000;
    
    // 提取该时间段的内容段落
    const lines = fileContent.split("\n");
    const relevantLines: string[] = [];
    let inRelevantSection = false;
    let sectionStartTime: number | null = null;
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      
      // 检测时间标记（如 "### 凌晨"、"### 00:39"）
      const timeMatch = line.match(/^###?\s*(\d{1,2}):?(\d{2})?|凌晨|早上|上午|下午|晚上/);
      
      if (timeMatch) {
        // 解析时间，判断是否在窗口内
        if (line.includes("凌晨") && windowHours <= 6) {
          inRelevantSection = true;
        } else if (timeMatch[1]) {
          const hour = parseInt(timeMatch[1], 10);
          const targetHour = date.getHours();
          if (Math.abs(hour - targetHour) <= windowHours / 2) {
            inRelevantSection = true;
          } else {
            inRelevantSection = false;
          }
        }
      }
      
      if (inRelevantSection) {
        relevantLines.push(line);
      }
    }
    
    // 如果没找到时间标记，直接返回整个文件的相关部分
    if (relevantLines.length === 0) {
      // 搜索关键词相关内容
      const keywordPattern = new RegExp(keyword, "i");
      const sections: string[] = [];
      let currentSection: string[] = [];
      
      for (const line of lines) {
        if (line.startsWith("## ")) {
          if (currentSection.length > 0) {
            sections.push(currentSection.join("\n"));
          }
          currentSection = [line];
        } else {
          currentSection.push(line);
        }
      }
      
      if (currentSection.length > 0) {
        sections.push(currentSection.join("\n"));
      }
      
      // 找包含关键词的段落
      const keywordSections = sections.filter(s => keywordPattern.test(s) || s.includes("方案") || s.includes("讨论"));
      
      if (keywordSections.length > 0) {
        return {
          content: keywordSections.join("\n\n"),
          source: memoryFile
        };
      }
    }
    
    if (relevantLines.length > 0) {
      return {
        content: relevantLines.join("\n"),
        source: memoryFile
      };
    }
    
    return null;
  } catch (err) {
    // 文件不存在或其他错误
    return null;
  }
}

// ============================
// 意图识别模块
// ============================

type IntentType = 'query' | 'decision' | 'recall' | 'confirm' | 'chat' | 'default';

/**
 * 意图识别：根据用户消息判断检索策略
 * 
 * 意图类型：
 * - query: 查询意图（高召回，降低阈值）
 * - decision: 决策意图（高精度，提高阈值）
 * - recall: 回忆意图（时间优先）
 * - confirm: 确认意图（最近QA优先）
 * - chat:闲聊意图（跳过检索）
 * - default: 默认（标准阈值）
 */
function detectIntent(query: string): IntentType {
  // 查询意图：问号、什么、哪个、怎么
  if (/\?|什么|哪个|怎么|如何|为什么/.test(query)) return 'query';
  
  // 决策意图：决定、选择、用吧
  if (/决定|选择|用.*吧|采用|方案是/.test(query)) return 'decision';
  
  // 回忆意图：记得、说过、讨论过、上次
  if (/记得|说过|讨论过|上次|之前|凌晨|昨天|回忆/.test(query)) return 'recall';
  
  // 确认意图：对吗、是不是、确认
  if (/对吗|是不是|确认|正确|没错/.test(query)) return 'confirm';
  
  //闲聊意图：哈哈、不错、好的
  if (/哈哈|不错|好的|谢谢|嗯|哦/.test(query)) return 'chat';
  
  return 'default';
}

/**
 * 根据意图调整检索配置
 */
function adjustConfigByIntent(intent: IntentType, baseConfig: RecallConfig): RecallConfig {
  const adjusted = { ...baseConfig };
  
  switch (intent) {
    case 'query':
      // 查询意图：高召回，降低阈值
      adjusted.scoreThreshold = 0.15;
      adjusted.maxResults = 10;
      break;
    
    case 'decision':
      // 决策意图：高精度，提高阈值
      adjusted.scoreThreshold = 0.4;
      adjusted.maxResults = 5;
      break;
    
    case 'recall':
      // 回忆意图：时间优先，降低衰减
      adjusted.scoreThreshold = 0.2;
      adjusted.temporalDecay.qaDecayLambda = 0.1;
      adjusted.temporalDecay.l1DecayLambda = 0.03;
      break;
    
    case 'confirm':
      // 确认意图：最近QA优先
      adjusted.scoreThreshold = 0.25;
      adjusted.maxResults = 3;
      break;
    
    case 'chat':
      //闲聊意图：跳过检索（返回空）
      adjusted.maxResults = 0;
      break;
    
    default:
      // 默认：标准配置
      break;
  }
  
  return adjusted;
}

// ============================
// 文本清理（去除元数据）
// ============================

function sanitizeText(text: string): string {
  let cleaned = text;
  cleaned = cleaned.replace(
    /(?:Conversation info|Sender|Thread starter|Replied message|Forwarded message context|Chat history since last reply)\s*\(untrusted[\s\S]*?\):\s*```json\s*[\s\S]*?```/g,
    ""
  );
  cleaned = cleaned.replace(/```json\s*\{[\s\S]*?"session[\s\S]*?\}\s*```/g, "");
  cleaned = cleaned.replace(/\[\[reply_to[^\]]*\]\]\s*/g, "");
  cleaned = cleaned.replace(/^\[[\w\d\-:+ ]+\]\s*/gm, "");
  cleaned = cleaned.replace(/\n{3,}/g, "\n\n").trim();
  return cleaned;
}

// ============================
// 类型定义
// ============================

/**
 * P0-1: 动态解析 memory-tdai 插件依赖（better-sqlite3 / sqlite-vec）
 * 优先级：env TDAI_TDAI_HOME > 相对 __dirname > 绝对路径兜底 > Node 默认解析
 */
function loadTdaiModule(moduleName: string): any {
  const candidates: string[] = [];
  if (process.env.TDAI_TDAI_HOME) {
    candidates.push(path.join(process.env.TDAI_TDAI_HOME, 'node_modules', moduleName));
  }
  candidates.push(path.join(__dirname, '..', 'memory-tdai', 'node_modules', moduleName));
  candidates.push(path.join('/root/.openclaw/extensions/memory-tdai/node_modules', moduleName));
  for (const c of candidates) {
    try {
      return require(c);
    } catch {
      // 尝试下一个候选
    }
  }
  // 最后兜底：Node 默认解析（插件自身 node_modules 装了就用）
  return require(moduleName);
}

/**
 * P0-1: 读取 embedding 配置，优先级：
 *   1) openclaw.json plugins.entries["memory-tdai"].config.embedding（与主插件共用密钥，推荐）
 *   2) 插件自身 api.config.embedding（兼容旧配置方式）
 *   3) 返回 undefined → VectorSearch 用 env TDAI_EMBED_* / 默认值兜底
 */
function tryReadEmbedConfig(api: any): { baseUrl?: string; model?: string; apiKey?: string; dimensions?: number } | undefined {
  // 1) 从 openclaw.json 的 memory-tdai 插件配置段读取（optimizer 自身 config 通常为空，密钥在 memory-tdai 段）
  try {
    const openclawHome = process.env.OPENCLAW_HOME || '/root/.openclaw';
    const cfgPath = path.join(openclawHome, 'openclaw.json');
    if (fsSync.existsSync(cfgPath)) {
      const root = JSON.parse(fsSync.readFileSync(cfgPath, 'utf-8'));
      const emb = root?.plugins?.entries?.['memory-tdai']?.config?.embedding;
      if (emb?.apiKey) {
        return {
          baseUrl: emb.baseUrl,
          model: emb.model,
          apiKey: emb.apiKey,
          dimensions: emb.dimensions,
        };
      }
    }
  } catch {
    // 读取失败则继续下一级
  }
  // 2) 兼容：插件自身 api.config
  try {
    const cfg = api?.config || api?.getConfig?.() || undefined;
    if (cfg?.embedding && cfg.embedding.apiKey) {
      return {
        baseUrl: cfg.embedding.baseUrl,
        model: cfg.embedding.model,
        apiKey: cfg.embedding.apiKey,
        dimensions: cfg.embedding.dimensions,
      };
    }
  } catch {
    // 读取失败则走 env / 默认
  }
  return undefined;
}

interface MemoryItem {
  record_id: string;
  content: string;
  type: string;
  priority: number;
  score?: number;
  source: string;
  timestamp?: number;
  session_key?: string;
}

interface RecallConfig {
  maxResults: number;
  scoreThreshold: number;
  cronFilter: boolean;
  /** 记忆召回作用域：global=全部会话 / session=仅当前会话 / hybrid=当前会话优先+全局补充 */
  scope: 'global' | 'session' | 'hybrid';
  /** 当前会话 sessionKey（用于 session/hybrid 作用域过滤与排序） */
  sessionKey?: string;
  temporalDecay: {
    enabled: boolean;
    qaDecayLambda: number;
    l1DecayLambda: number;
    maxAgeDays: number;
  };
}

const defaultConfig: RecallConfig = {
  maxResults: 7,
  scoreThreshold: 0.3,
  cronFilter: true,
  // [2026-08-17] 默认作用域改为 session(只检索当前会话记忆, 隔离更严, 不跨会话注入)
  // 会话级记忆由 mode_state.json 的 memoryScope 可覆盖为 global/hybrid
  scope: 'session',
  temporalDecay: {
    enabled: true,
    qaDecayLambda: 0.2,
    l1DecayLambda: 0.05,
    maxAgeDays: 30
  }
};

/** 根据作用域过滤会话级记忆（session 作用域只保留当前会话；hybrid/global 不过滤） */
function isSessionAllowed(sessionKey: string | undefined, config: RecallConfig): boolean {
  if (!sessionKey) return true;
  // cron 会话始终不参与召回（由 cronFilter 单独控制，这里不重复处理）
  if (config.scope === 'session' && config.sessionKey) {
    return sessionKey === config.sessionKey;
  }
  return true;
}

// ============================
// 时间衰减
// ============================

function applyTemporalDecay(
  score: number,
  timestamp: number | undefined,
  lambda: number,
  maxAgeDays: number
): number {
  if (!timestamp || lambda <= 0) return score;
  const ageDays = (Date.now() - timestamp) / (1000 * 60 * 60 * 24);
  if (ageDays > maxAgeDays) return 0;
  return score * Math.exp(-lambda * ageDays);
}

function isCronSession(sessionKey: string | undefined): boolean {
  if (!sessionKey) return false;
  return sessionKey.includes(":cron:") || sessionKey.includes("cron-");
}

// ============================
// FTS5 关键词检索（jieba 分词 + BM25）
// ============================
// [2026-08-28] 并行双路落地：FTS5 作为独立一路（不依赖 embedding），
//   向量15 + FTS5 6 → 候选池(≤21) → RRF → MMR top7。
//   jieba 复用 memory-tdai 的 @node-rs/jieba（loadTdaiModule 跨插件加载），
//   不可用时回退 Unicode 正则分词（仍可用但中文召回质量降级）。

let _jieba: any = null;
let _jiebaTried = false;

function getJieba(): any {
  if (_jiebaTried) return _jieba;
  _jiebaTried = true;
  try {
    const jiebaMod = loadTdaiModule('@node-rs/jieba');
    let dict: any;
    try {
      dict = loadTdaiModule('@node-rs/jieba/dict');
    } catch { /* 无 dict 时 Jieba 用默认词库 */ }
    _jieba = dict ? jiebaMod.Jieba.withDict(dict) : new jiebaMod.Jieba();
  } catch {
    _jieba = null; // 标记不可用，不重试
  }
  return _jieba;
}

/** 高频中文停用词（只收功能词，避免噪声） */
const ZH_STOP_WORDS = new Set([
  "的", "了", "在", "是", "我", "有", "和", "就", "不", "人", "都", "一",
  "一个", "上", "也", "很", "到", "说", "要", "去", "你", "会", "着",
  "没有", "看", "好", "自己", "这", "他", "她", "它", "们", "那",
  "吗", "吧", "呢", "啊", "呀", "哦", "嗯",
]);

/**
 * 构建 FTS5 MATCH 查询串：jieba cutForSearch 分词 → '"词" OR "词"'。
 * 表内容是 jieba 预分词存储（schema v2），查询词需分词才能命中中文。
 * 分词失败回退 Unicode 正则拆分。
 */
function buildFtsQueryOptimizer(raw: string): string | null {
  const jieba = getJieba();
  let tokens: string[];
  if (jieba && typeof jieba.cutForSearch === 'function') {
    tokens = jieba.cutForSearch(raw, true)
      .map((t: string) => t.trim())
      .filter((t: string) => {
        if (!t) return false;
        if (!/[\p{L}\p{N}]/u.test(t)) return false;
        if (ZH_STOP_WORDS.has(t)) return false;
        return true;
      });
    tokens = [...new Set(tokens)];
  } else {
    tokens = raw.match(/[\p{L}\p{N}_]+/gu)?.map(t => t.trim()).filter(Boolean) ?? [];
  }
  if (tokens.length === 0) return null;
  return tokens.map(t => `"${t.replace(/"/g, '""')}"`).join(" OR ");
}

/** BM25 rank（负数=越相关）→ 0-1 分数（与 openclaw 核心 hybrid.ts 同式） */
function ftsRankToScore(rank: number): number {
  if (!Number.isFinite(rank)) return 1 / (1 + 999);
  if (rank < 0) {
    const relevance = -rank;
    return relevance / (1 + relevance);
  }
  return 1 / (1 + rank);
}

// ============================
// 向量检索模块
// ============================

class VectorSearch {
  private db: any = null;
  private initialized = false;
  private dimensions = 2048;
    private vecExtPath = "";  // 动态获取
  private vecLoaded = false;
  // P0-1: embedding 配置外置（不再强制写死）
  // 优先级：环境变量 TDAI_EMBED_BASE_URL/TDAI_EMBED_MODEL/TDAI_EMBED_API_KEY
  //        > register() 注入的插件配置（来自 openclaw.json plugins.entries.memory-tdai.config.embedding）
  //        > 默认值兜底（保持旧行为，零配置可运行）
  private embedConfig = {
    baseUrl: process.env.TDAI_EMBED_BASE_URL || "https://ark.cn-beijing.volces.com/api/coding/v3",
    model: process.env.TDAI_EMBED_MODEL || "doubao-embedding-vision",
    apiKey: process.env.TDAI_EMBED_API_KEY || "",
  };

  // P0-2: embedding 结果缓存（避免同轮/相近轮重复请求），TTL 5 分钟
  private embedCache = new Map<string, { vec: Float32Array; ts: number }>();
  private embedCacheTTL = 5 * 60 * 1000;

  constructor(embedConfig?: { baseUrl?: string; model?: string; apiKey?: string; dimensions?: number }) {
    if (embedConfig?.baseUrl) this.embedConfig.baseUrl = embedConfig.baseUrl;
    if (embedConfig?.model) this.embedConfig.model = embedConfig.model;
    if (embedConfig?.apiKey) this.embedConfig.apiKey = embedConfig.apiKey;
    if (embedConfig?.dimensions) this.dimensions = embedConfig.dimensions;
  }

  async initialize(dbPath: string): Promise<void> {
    try {
      // P0-1: 动态解析 memory-tdai 的 node_modules（env 指定 > 相对路径 > 绝对路径兜底）
      const Database = loadTdaiModule('better-sqlite3');
      // 使用只读模式，避免与 TDAI 的写连接冲突
      this.db = new Database(dbPath, { readonly: true, fileMustExist: true });
      
      // 设置 busy_timeout 等待锁释放（5秒）
      this.db.exec("PRAGMA busy_timeout = 5000");
      
      // 加载 sqlite-vec 扩展（使用 sqlite-vec 包提供的 getLoadablePath）
      try {
        const sqliteVec = loadTdaiModule('sqlite-vec');
        this.vecExtPath = sqliteVec.getLoadablePath();
        this.db.loadExtension(this.vecExtPath);
        this.vecLoaded = true;
        console.log(`[Optimizer] VectorSearch 初始化完成 (dim=${this.dimensions}, vec=loaded from ${this.vecExtPath}, readonly=true)`);
      } catch (extErr) {
        console.error("[Optimizer] ⚠️ 向量扩展加载失败:", (extErr as Error).message);
        console.error("[Optimizer] 记忆检索将不可用，请检查 sqlite-vec 安装");
        this.vecLoaded = false;
      }
      
      this.initialized = true;
    } catch (err) {
      console.error("[Optimizer] ⚠️ VectorSearch 初始化失败:", (err as Error).message);
      console.error("[Optimizer] 记忆检索将不可用，请检查数据库配置");
      this.initialized = true;
    }
  }

  /**
   * 调用 ONNX Server 获取 embedding（带缓存）
   */
  async getEmbedding(text: string): Promise<Float32Array | null> {
    // P0-2: 先查缓存
    const hit = this.embedCache.get(text);
    if (hit && Date.now() - hit.ts < this.embedCacheTTL) {
      return hit.vec;
    }
    try {
      const response = await fetch(this.embedConfig.baseUrl + "/embeddings", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": "Bearer " + this.embedConfig.apiKey,
        },
        body: JSON.stringify({ 
          input: text, 
          model: this.embedConfig.model,
          dimensions: this.dimensions,
        })
      });
      
      if (!response.ok) {
        console.log(`[Optimizer] ONNX 请求失败: ${response.status}`);
        return null;
      }
      
      const data = await response.json() as { data?: Array<{ embedding?: number[] }> };
      if (data.data?.[0]?.embedding && Array.isArray(data.data[0].embedding)) {
        const vec = new Float32Array(data.data[0].embedding);
        this.embedCache.set(text, { vec, ts: Date.now() });
        return vec;
      }
      return null;
    } catch (e) {
      console.log(`[Optimizer] Embedding 获取错误: ${e}`);
      return null;
    }
  }

  /**
   * P0-2: 批量获取 embedding（一次网络请求），失败自动降级为逐条
   * 返回与输入等长的数组，缺失项为 null
   */
  async getEmbeddings(texts: string[]): Promise<(Float32Array | null)[]> {
    if (texts.length === 0) return [];
    if (texts.length === 1) return [await this.getEmbedding(texts[0])];

    const results: (Float32Array | null)[] = new Array(texts.length).fill(null);
    const missingIdx: number[] = [];
    const missingTexts: string[] = [];

    texts.forEach((t, i) => {
      const hit = this.embedCache.get(t);
      if (hit && Date.now() - hit.ts < this.embedCacheTTL) {
        results[i] = hit.vec;
      } else {
        missingIdx.push(i);
        missingTexts.push(t);
      }
    });

    if (missingTexts.length === 0) return results;

    // P0-2: 过滤空白/空字符串文本（OpenAI 兼容 API 拒绝空 input，400 "input could not be empty"）
    const validTexts: string[] = [];
    const validIdx: number[] = [];
    missingTexts.forEach((t, i) => {
      if (t && t.trim()) {
        validTexts.push(t);
        validIdx.push(missingIdx[i]);
      } else {
        results[missingIdx[i]] = null; // 空白文本直接标记为缺失
      }
    });
    if (validTexts.length === 0) return results;

    // P0-2: 批量请求（OpenAI 兼容 /embeddings 支持 input 数组）
    // 注意：火山方舟 Embeddings API 单次批量上限 10 条（超出返回 400 "input limit exceeded: max 10"），
    // 因此按 10 条分片请求；任一请求失败则整批降级逐条
    const CHUNK_SIZE = 10;
    let batchFailed = false;
    for (let c = 0; c < validTexts.length && !batchFailed; c += CHUNK_SIZE) {
      const chunkTexts = validTexts.slice(c, c + CHUNK_SIZE);
      const chunkIdx = validIdx.slice(c, c + CHUNK_SIZE);
      try {
        const response = await fetch(this.embedConfig.baseUrl + "/embeddings", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + this.embedConfig.apiKey,
          },
          body: JSON.stringify({
            input: chunkTexts,
            model: this.embedConfig.model,
            dimensions: this.dimensions,
          })
        });
        if (response.ok) {
          const data = await response.json() as { data?: Array<{ index?: number; embedding?: number[] }> };
          if (Array.isArray(data.data)) {
            data.data.forEach((item, seq) => {
              const idx = typeof item.index === 'number' ? item.index : seq;
              const target = chunkIdx[idx];
              if (target !== undefined && item.embedding && Array.isArray(item.embedding)) {
                const vec = new Float32Array(item.embedding);
                results[target] = vec;
                this.embedCache.set(texts[target], { vec, ts: Date.now() });
              }
            });
          }
        } else {
          batchFailed = true;
          const errBody = await response.text().catch(() => "");
          console.log(`[Optimizer] 批量 embedding 失败: ${response.status} ${errBody.slice(0, 300)}, 降级逐条`);
        }
      } catch (e) {
        batchFailed = true;
        console.log(`[Optimizer] 批量 embedding 错误: ${e}, 降级逐条`);
      }
    }

    // 补齐批量请求失败/缺失的项（空白文本直接跳过，无 embedding 意义）
    for (const i of missingIdx) {
      if (!results[i]) {
        const t = texts[i];
        if (!t || !t.trim()) continue;
        results[i] = await this.getEmbedding(t);
      }
    }
    return results;
  }

  /**
   * 向量检索 QA pairs
   */
  async searchQAVector(queryEmbedding: Float32Array, config: RecallConfig, sliceLimit?: number): Promise<MemoryItem[]> {
    if (!this.db || !this.initialized || !this.vecLoaded) return [];

    try {
      const sql = `
        SELECT v.qa_id, v.distance, p.question, p.answer, p.session_key, p.q_timestamp
        FROM qa_vec v
        JOIN qa_pairs p ON v.qa_id = p.qa_id
        WHERE v.embedding MATCH ? AND v.k = ? AND p.status != 'ack'
        ORDER BY v.distance ASC
        LIMIT 20
      `;
      
      const rows = this.db.prepare(sql).all(
        Buffer.from(queryEmbedding.buffer),
        20
      ) as any[];

      let results: MemoryItem[] = rows
        .filter(r => !config.cronFilter || !isCronSession(r.session_key))
        .filter(r => isSessionAllowed(r.session_key, config))
        .map(r => {
          // distance 是余弦距离，转换为相似度
          const score = 1.0 - r.distance;
          return {
            record_id: r.qa_id,
            content: `Q: ${r.question}\nA: ${r.answer}`,
            type: 'qa',
            priority: 60,
            score,
            source: 'qa_vec',
            timestamp: r.q_timestamp,
            session_key: r.session_key
          };
        });

      // 应用时间衰减
      if (config.temporalDecay.enabled) {
        results = results
          .map(r => ({
            ...r,
            score: applyTemporalDecay(
              r.score || 1.0,
              r.timestamp,
              config.temporalDecay.qaDecayLambda,
              7
            )
          }))
          .filter(r => (r.score || 0) > config.scoreThreshold);
      }

      // [2026-08-28] 并行双路：QA 向量取前 sliceLimit（默认 maxResults，双路时传 10）
      return results.slice(0, sliceLimit ?? config.maxResults);
    } catch (e) {
      console.log(`[Optimizer] QA 向量检索错误: ${e}`);
      return [];
    }
  }

  /**
   * 向量检索 L1 记忆
   */
  async searchL1Vector(queryEmbedding: Float32Array, config: RecallConfig, sliceLimit?: number): Promise<MemoryItem[]> {
    if (!this.db || !this.initialized || !this.vecLoaded) return [];

    try {
      const sql = `
        SELECT v.record_id, v.distance, r.content, r.type, r.priority, r.session_key, r.timestamp_start
        FROM l1_vec v
        JOIN l1_records r ON v.record_id = r.record_id
        WHERE v.embedding MATCH ? AND v.k = ?
        ORDER BY v.distance ASC
        LIMIT 20
      `;
      
      const rows = this.db.prepare(sql).all(
        Buffer.from(queryEmbedding.buffer),
        20
      ) as any[];

      let results: MemoryItem[] = rows
        .filter(r => !config.cronFilter || !isCronSession(r.session_key))
        .filter(r => isSessionAllowed(r.session_key, config))
        .filter(r => r.type !== 'persona')
        .map(r => {
          const score = 1.0 - r.distance;
          return {
            record_id: r.record_id,
            content: r.content,
            type: r.type || 'episodic',
            priority: r.priority || 50,
            score,
            source: 'l1_vec',
            timestamp: r.timestamp_start ? new Date(r.timestamp_start).getTime() : undefined,
            session_key: r.session_key
          };
        });

      // 应用时间衰减
      if (config.temporalDecay.enabled) {
        results = results
          .map(r => ({
            ...r,
            score: applyTemporalDecay(
              r.score || 1.0,
              r.timestamp,
              config.temporalDecay.l1DecayLambda,
              config.temporalDecay.maxAgeDays
            )
          }))
          .filter(r => (r.score || 0) > config.scoreThreshold);
      }

      // [2026-08-28] 并行双路：L1 向量取前 sliceLimit（默认 maxResults，双路时传 5）
      return results.slice(0, sliceLimit ?? config.maxResults);
    } catch (e) {
      console.log(`[Optimizer] L1 向量检索错误: ${e}`);
      return [];
    }
  }

  /**
   * 关键词 fallback 检索 QA
   */
  async searchQAKeywords(query: string, config: RecallConfig): Promise<MemoryItem[]> {
    if (!this.db) return [];

    const keywords = query.split(/\s+/).filter(k => k.length >= 2).slice(0, 5);
    if (keywords.length === 0) return [];

    try {
      const likeClauses = keywords.map(() => `(question LIKE ? OR answer LIKE ?)`).join(' OR ');
      const params = keywords.flatMap(k => [`%${k}%`, `%${k}%`]);

      const sql = `
        SELECT qa_id, question, answer, session_key, q_timestamp
        FROM qa_pairs
        WHERE ${likeClauses} AND status != 'ack'
        ORDER BY q_timestamp DESC
        LIMIT 20
      `;

      const rows = this.db.prepare(sql).all(...params) as any[];

      let results: MemoryItem[] = rows
        .filter(r => !config.cronFilter || !isCronSession(r.session_key))
        .filter(r => isSessionAllowed(r.session_key, config))
        .map(r => ({
          record_id: r.qa_id,
          content: `Q: ${r.question}\nA: ${r.answer}`,
          type: 'qa',
          priority: 60,
          score: 0.5,
          source: 'qa_kw',
          timestamp: r.q_timestamp,
          session_key: r.session_key
        }));

      return results.slice(0, config.maxResults);
    } catch (e) {
      console.log(`[Optimizer] QA 关键词检索错误: ${e}`);
      return [];
    }
  }

  /**
   * 关键词 fallback 检索 L1
   */
  async searchL1Keywords(query: string, config: RecallConfig): Promise<MemoryItem[]> {
    if (!this.db) return [];

    const keywords = query.split(/\s+/).filter(k => k.length >= 2).slice(0, 5);
    if (keywords.length === 0) return [];

    try {
      const likeClauses = keywords.map(() => `content LIKE ?`).join(' OR ');
      const params = keywords.map(k => `%${k}%`);

      const sql = `
        SELECT record_id, content, type, priority, session_key, timestamp_start
        FROM l1_records
        WHERE content IS NOT NULL 
          AND type != 'persona'
          AND ${likeClauses}
        ORDER BY timestamp_start DESC
        LIMIT 20
      `;

      const rows = this.db.prepare(sql).all(...params) as any[];

      let results: MemoryItem[] = rows
        .filter(r => !config.cronFilter || !isCronSession(r.session_key))
        .filter(r => isSessionAllowed(r.session_key, config))
        .map(r => ({
          record_id: r.record_id,
          content: r.content,
          type: r.type || 'episodic',
          priority: r.priority || 50,
          score: 0.5,
          source: 'l1_kw',
          timestamp: r.timestamp_start ? new Date(r.timestamp_start).getTime() : undefined,
          session_key: r.session_key
        }));

      return results.slice(0, config.maxResults);
    } catch (e) {
      console.log(`[Optimizer] L1 关键词检索错误: ${e}`);
      return [];
    }
  }

  /**
   * P1-3: 时间窗口检索（l0_conversations 按真实 timestamp 过滤）
   * 替代/优先于 workspace/memory 文件直读——向量库是权威数据源
   */
  async searchByTimeWindow(startMs: number, endMs: number, config: RecallConfig, limit: number = 10): Promise<MemoryItem[]> {
    if (!this.db || !this.initialized) return [];

    try {
      const rows = this.db.prepare(`
        SELECT record_id, message_text, session_key, timestamp
        FROM l0_conversations
        WHERE timestamp >= ? AND timestamp < ?
        ORDER BY timestamp DESC
        LIMIT ?
      `).all(startMs, endMs, limit) as any[];

      return rows
        .filter(r => !config.cronFilter || !isCronSession(r.session_key))
        .map(r => ({
          record_id: r.record_id,
          content: (r.message_text || '').trim(),
          type: 'l0',
          priority: 40,
          score: 0.9,
          source: 'time_window',
          timestamp: r.timestamp,
          session_key: r.session_key
        }))
        .filter(r => r.content.length > 0);
    } catch (e) {
      console.log(`[Optimizer] 时间窗口向量检索错误: ${e}`);
      return [];
    }
  }

  /**
   * FTS5 关键词检索（BM25）：L1 结构化 + L0 对话 并行查询，合并取 limit 条。
   * [2026-08-28] 并行双路新增——不依赖 embedding，embedding 失败时天然兜底。
   * 返回原文（content_original / message_text_original），source 标记 fts5_l1/fts5_l0。
   */
  async searchFts5(query: string, config: RecallConfig, limit = 6): Promise<MemoryItem[]> {
    if (!this.db || !this.initialized) return [];
    try {
      const ftsQuery = buildFtsQueryOptimizer(query);
      if (!ftsQuery) return [];
      const half = Math.ceil(limit / 2);

      // L1 结构化记忆（原文列 content_original）
      const l1Rows = this.db.prepare(`
        SELECT record_id, content_original AS content, type, priority, session_key, timestamp_start, bm25(l1_fts) AS rank
        FROM l1_fts
        WHERE l1_fts MATCH ?
        ORDER BY rank
        LIMIT ?
      `).all(ftsQuery, half) as any[];

      // L0 对话原文（原文列 message_text_original）
      const l0Rows = this.db.prepare(`
        SELECT record_id, message_text_original AS content, session_key, timestamp, bm25(l0_fts) AS rank
        FROM l0_fts
        WHERE l0_fts MATCH ?
        ORDER BY rank
        LIMIT ?
      `).all(ftsQuery, half) as any[];

      const items: MemoryItem[] = [];
      for (const r of l1Rows) {
        if (config.cronFilter && isCronSession(r.session_key)) continue;
        if (!isSessionAllowed(r.session_key, config)) continue;
        items.push({
          record_id: r.record_id,
          content: r.content,
          type: r.type || 'episodic',
          priority: r.priority || 50,
          score: ftsRankToScore(r.rank),
          source: 'fts5_l1',
          timestamp: r.timestamp_start ? new Date(r.timestamp_start).getTime() : undefined,
          session_key: r.session_key,
        });
      }
      for (const r of l0Rows) {
        if (config.cronFilter && isCronSession(r.session_key)) continue;
        if (!isSessionAllowed(r.session_key, config)) continue;
        items.push({
          record_id: r.record_id,
          content: r.content,
          type: 'qa',
          priority: 60,
          score: ftsRankToScore(r.rank),
          source: 'fts5_l0',
          timestamp: r.timestamp ? new Date(r.timestamp).getTime() : undefined,
          session_key: r.session_key,
        });
      }
      return items.slice(0, limit);
    } catch (e) {
      console.log(`[Optimizer] FTS5 检索错误: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  }

  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

// ============================
// 向量相似度计算
// ============================

function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

// ============================
// 语义去重（基于向量相似度）
// ============================

async function semanticDedup(
  memories: MemoryItem[],
  vectorSearch: VectorSearch,
  threshold: number = 0.85
): Promise<MemoryItem[]> {
  if (memories.length <= 1) return memories;

  // P0-2: 精确内容预去重（相同 content 只保留最新），减少 embedding 调用
  const contentSeen = new Map<string, MemoryItem>();
  for (const m of memories) {
    const key = m.content.trim();
    const existing = contentSeen.get(key);
    if (!existing || (m.timestamp || 0) > (existing.timestamp || 0)) {
      contentSeen.set(key, m);
    }
  }
  const dedupInput = Array.from(contentSeen.values());

  // P0-2: 批量获取 embedding（单次网络请求，带缓存）
  const embeddings: Map<string, Float32Array> = new Map();
  const vecs = await vectorSearch.getEmbeddings(dedupInput.map(m => m.content));
  dedupInput.forEach((m, i) => {
    const v = vecs[i];
    if (v) embeddings.set(m.record_id, v);
  });

  // 如果没有足够的 embedding，直接返回原列表
  if (embeddings.size < 2) {
    console.log(`[Optimizer] 语义去重: embedding 数量不足 (${embeddings.size}), 跳过去重`);
    return dedupInput;
  }

  // 语义去重
  const result: MemoryItem[] = [];
  const seenIds: Set<string> = new Set();

  // 按时间优先 + 分数次优排序（最新的优先）
  const sorted = [...dedupInput].sort((a, b) => {
    // 1. 时间戳优先（最新的优先）
    const tsA = a.timestamp || 0;
    const tsB = b.timestamp || 0;
    if (tsA !== tsB) return tsB - tsA;  // 新的优先
    // 2. 分数次优（时间相同时，分数高的优先）
    return (b.score || 0) - (a.score || 0);
  });
  
  for (const m of sorted) {
    if (seenIds.has(m.record_id)) continue;
    
    const mEmb = embeddings.get(m.record_id);
    if (!mEmb) {
      result.push(m);
      seenIds.add(m.record_id);
      continue;
    }
    
    // 检查是否与已选中的记忆语义重复
    let isDuplicate = false;
    for (const existing of result) {
      const existingEmb = embeddings.get(existing.record_id);
      if (!existingEmb) continue;
      
      const sim = cosineSimilarity(mEmb, existingEmb);
      if (sim > threshold) {
        isDuplicate = true;
        console.log(`[Optimizer] 语义去重: ${m.record_id.substring(0, 20)}... 与 ${existing.record_id.substring(0, 20)}... 相似度 ${sim.toFixed(3)} > ${threshold}, 丢弃`);
        break;
      }
    }
    
    if (!isDuplicate) {
      result.push(m);
      seenIds.add(m.record_id);
    }
  }
  
  console.log(`[Optimizer] 语义去重: ${dedupInput.length} → ${result.length} 条`);
  return result;
}

// ============================
// RRF 重排
// ============================

function rrfRerank(memories: MemoryItem[], k: number = 60): MemoryItem[] {
  const bySource: Map<string, MemoryItem[]> = new Map();
  
  for (const m of memories) {
    const src = m.source || 'unknown';
    if (!bySource.has(src)) bySource.set(src, []);
    bySource.get(src)!.push(m);
  }

  const rrfScores: Map<string, number> = new Map();
  
  for (const [source, items] of bySource) {
    items.sort((a, b) => (b.score || 0) - (a.score || 0));
    items.forEach((item, rank) => {
      const current = rrfScores.get(item.record_id) || 0;
      rrfScores.set(item.record_id, current + 1 / (k + rank + 1));
    });
  }

  const deduped = new Map<string, MemoryItem>();
  for (const m of memories) {
    if (!deduped.has(m.record_id)) {
      deduped.set(m.record_id, {
        ...m,
        score: rrfScores.get(m.record_id) || 0
      });
    }
  }

  return Array.from(deduped.values())
    .sort((a, b) => (b.score || 0) - (a.score || 0));
}

// ============================
// MMR 多样重排（RRF 之后「相关+多样」贪心）
// ============================
// [2026-08-28] 真实链路落地：在 rrfRerank 之后用 MMR 替代 semanticDedup。
//   - rel = RRF score 归一化（0-1，rrfRerank 已计算）
//   - 向量 = getEmbeddings 批量（缓存 + 一次 API 调用，与 semanticDedup 同源）
//   - 精确 content 预去重（零成本保底，相同内容只保留最新）
//   - 无向量 / 失败 → 按 rel 降序返回（安全退化，不阻断注入）
//   - 首项保证最相关；后续在相关与多样间权衡（MMR 契约）
//   - 参数来自 openclaw.json plugins.entries.memory-tdai.config.recall.mmr（单点配置全局生效）
interface MmrRuntimeConfig {
  enabled: boolean;
  lambda: number;
  candidatePool: number;
  topN: number;
}

function loadMmrConfig(): MmrRuntimeConfig {
  const defaults: MmrRuntimeConfig = { enabled: true, lambda: 0.7, candidatePool: 20, topN: 7 };
  try {
    const openclawHome = process.env.OPENCLAW_HOME || '/root/.openclaw';
    const cfgPath = path.join(openclawHome, 'openclaw.json');
    if (fsSync.existsSync(cfgPath)) {
      const root = JSON.parse(fsSync.readFileSync(cfgPath, 'utf-8'));
      const mmr = root?.plugins?.entries?.['memory-tdai']?.config?.recall?.mmr;
      if (mmr && typeof mmr === 'object') {
        return {
          enabled: mmr.enabled !== false, // 显式 false 才关闭（默认启用）
          lambda: typeof mmr.lambda === 'number' ? mmr.lambda : defaults.lambda,
          candidatePool: typeof mmr.candidatePool === 'number' ? mmr.candidatePool : defaults.candidatePool,
          topN: typeof mmr.topN === 'number' ? mmr.topN : defaults.topN,
        };
      }
    }
  } catch { /* 读取失败走默认 */ }
  return defaults;
}

/** MMR 贪心选择（纯函数，复用 Optimizer 的 cosineSimilarity）。候选不足 topN 也保证首项最相关。 */
function mmrSelect(
  items: { item: MemoryItem; rel: number; vector?: Float32Array }[],
  lambda: number,
  topN: number
): { item: MemoryItem; rel: number; vector?: Float32Array }[] {
  if (!items || items.length === 0 || topN <= 0) return [];
  if (items.length <= topN) {
    return [...items].sort((a, b) => b.rel - a.rel);
  }
  if (lambda >= 1) {
    return [...items].sort((a, b) => b.rel - a.rel).slice(0, topN);
  }
  const selected: { item: MemoryItem; rel: number; vector?: Float32Array }[] = [];
  const remaining = [...items];
  while (selected.length < topN && remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const c = remaining[i];
      let maxSim = 0;
      if (c.vector && selected.length > 0) {
        for (const s of selected) {
          if (!s.vector) continue;
          const sim = cosineSimilarity(c.vector, s.vector);
          if (sim > maxSim) maxSim = sim;
        }
      }
      const score = lambda * c.rel - (1 - lambda) * maxSim;
      if (score > bestScore) { bestScore = score; bestIdx = i; }
    }
    selected.push(remaining.splice(bestIdx, 1)[0]);
  }
  return selected;
}

async function mmrRerankMemories(
  memories: MemoryItem[],
  vectorSearch: VectorSearch,
  config: RecallConfig,
  mmrCfg: MmrRuntimeConfig
): Promise<MemoryItem[]> {
  if (memories.length <= 1) return memories;

  // 1) 精确 content 预去重（相同 content 只保留最新）——零成本保底
  const contentSeen = new Map<string, MemoryItem>();
  for (const m of memories) {
    const key = m.content.trim();
    const existing = contentSeen.get(key);
    if (!existing || (m.timestamp || 0) > (existing.timestamp || 0)) contentSeen.set(key, m);
  }
  const input = Array.from(contentSeen.values());

  // 2) 候选池取前 candidatePool（MMR 只作用于高相关候选，控制 embedding 量）
  const pool = input.slice(0, mmrCfg.candidatePool);
  if (pool.length <= 1) return pool;

  // 3) 批量取向量（带缓存，一次 API 调用；失败 → 安全退化按 rel 降序，不阻断注入）
  let vecs: (Float32Array | null)[];
  try {
    vecs = await vectorSearch.getEmbeddings(pool.map(m => m.content));
  } catch {
    return [...pool].sort((a, b) => (b.score || 0) - (a.score || 0));
  }

  const maxRel = Math.max(...pool.map(m => m.score || 0));
  if (maxRel <= 0) return pool;

  const candidates = pool.map((m, i) => ({
    item: m,
    rel: (m.score || 0) / maxRel,
    vector: vecs[i] || undefined,
  }));

  // 4) MMR 贪心选择（首项最相关；后续相关+多样）
  const topN = Math.max(mmrCfg.topN, config.maxResults);
  const selected = mmrSelect(candidates, mmrCfg.lambda, topN);

  // 5) 还原 MemoryItem（保持 MMR 选择顺序）
  return selected.map(c => c.item);
}

// ============================
// 插件注册
// ============================

let sharedVectorSearch: VectorSearch | undefined;

export default function register(api: OpenClawPluginApi) {
  // P0-1: 路径外置（env 优先，绝对路径兜底）
  const openclawHome = process.env.OPENCLAW_HOME || '/root/.openclaw';

  if (!sharedVectorSearch) {
    const dbPath = process.env.TDAI_VECTORS_DB || path.join(openclawHome, 'memory-tdai', 'vectors.db');
    sharedVectorSearch = new VectorSearch(tryReadEmbedConfig(api));
    sharedVectorSearch.initialize(dbPath).then(() => {
      console.log("[Optimizer] 统一检索插件初始化完成");
    });
  }
  const vectorSearch = sharedVectorSearch;

  // ===== B3-1-INJECTED =====
  // B3-1 召回预计算(异步) + 缓存命中(同步取) — 2026-08-17
  // 会话隔离修复: subagent/temp/cron/memory-scene 会话不参与检索
  // [FIX 2026-10-27 #2] 每条消息插件会被重新求值 4 次(日志实测 4 轮 Registering),
  // 模块级 Map 随每个模块实例重建 -> before_dispatch 写入的结果在 before_prompt_build 时已随旧实例丢失
  // (实测间隔 16.6s、TTL 120s 仍 100% 未命中)。提升到进程级 globalThis，跨模块实例存活。
  const RECALL_CACHE_SLOT = '__tdaiOptimizerRecallCacheV1';
  const recallCache: Map<string, { result: string; ts: number }> =
    (globalThis as any)[RECALL_CACHE_SLOT] || ((globalThis as any)[RECALL_CACHE_SLOT] = new Map());
  // B3-1 缓存 TTL 可配置: openclaw.json plugins.entries.memory-tdai-optimizer.config.recallTtlMs
  const pluginCfg = (api as any).pluginConfig || (api as any).config || {};
  // [FIX 2026-10-27] TTL 10s 在真实链路上必然过期:
  //   before_dispatch 预计算完成 → before_prompt_build 实测间隔 9.8~11.9s(钉钉/webchat 均如此),
  //   10s TTL 导致缓存自上线起 100% 未命中。默认改为 120s。
  //   跨消息错配由"before_dispatch 必先覆盖同 sessionKey 缓存"+"命中即消费"共同保证。
  const RECALL_TTL_MS = typeof pluginCfg.recallTtlMs === 'number' && pluginCfg.recallTtlMs > 0
    ? pluginCfg.recallTtlMs
    : 120000;

  function cacheGet(sessionKey: string | undefined): string | null {
    if (!sessionKey) return null;
    const entry = recallCache.get(sessionKey);
    if (!entry) return null;
    if (Date.now() - entry.ts > RECALL_TTL_MS) { recallCache.delete(sessionKey); return null; }
    // [FIX 2026-10-27] 命中即消费: 一次预计算只服务一次 prompt build,
    // 避免同一 session 的后续 prompt(工具循环/下一条消息)复用旧召回结果。
    recallCache.delete(sessionKey);
    return entry.result;
  }
  function cacheSet(sessionKey: string | undefined, result: string): void {
    if (!sessionKey) return;
    recallCache.set(sessionKey, { result, ts: Date.now() });
    console.log(`[Optimizer] 预计算缓存写入 (session=${sessionKey}, ${result.length} chars, size=${recallCache.size})`);
    if (recallCache.size > 64) {
      const now = Date.now();
      for (const [k, v] of recallCache) if (now - v.ts > RECALL_TTL_MS) recallCache.delete(k);
    }
  }
  function shouldSkipSession(sessionKey: string | undefined): boolean {
    if (!sessionKey) return true;
    return sessionKey.includes(":subagent:")
      || sessionKey.startsWith("temp:")
      || sessionKey.includes(":memory-scene-extract-")
      || sessionKey.includes(":cron:");
  }
  function extractSessionKey(ctx: any, event: any): string | undefined {
    return ctx?.sessionKey || ctx?.session_key || event?.sessionKey || event?.session_key;
  }

  /** 统一召回计算(同步): 原 before_prompt_build 全部逻辑, 返回 appendSystemContext 或 null */
  async function computeRecall(event: any, ctx: any): Promise<string | null> {
    const rawText = event?.prompt || event?.content || event?.userMessage?.content || ctx?.userMessage?.content || "";
    const userText = sanitizeText(rawText);
    
    console.log(`[Optimizer] computeRecall 触发, query="${userText.substring(0, 30)}..."`);
    
    if (!userText) return null;

    // ============================
    // P0: 意图识别
    // ============================
    const intent = detectIntent(userText);
    console.log(`[Optimizer] 意图识别: ${intent}`);
    
    // 根据意图调整检索配置
    let config = adjustConfigByIntent(intent, defaultConfig);

    // ============================
    // 会话级记忆作用域：提取当前 sessionKey + 解析 memoryScope
    // ============================
    const curSessionKey = ctx?.sessionKey || ctx?.session_key || event?.sessionKey || event?.session_key;
    config.sessionKey = curSessionKey || undefined;

    // 读取 session-mode 插件写入的 memoryScope（best-effort，缺省用 hybrid）
    // mode_state 由 session-mode 按稳定标识 sessionKey 存储
    try {
      const sessionHome = process.env.OPENCLAW_HOME || '/root/.openclaw';
      const statePath = `${sessionHome}/sessions/${curSessionKey}/mode_state.json`;
      const fs = require('fs');
      if (curSessionKey && fsSync.existsSync(statePath)) {
        const st = JSON.parse(fsSync.readFileSync(statePath, 'utf-8'));
        if (st && (st.memoryScope === 'global' || st.memoryScope === 'session' || st.memoryScope === 'hybrid')) {
          config.scope = st.memoryScope;
        }
      }
    } catch (e) {
      // 读取失败则使用默认 hybrid
    }
    console.log(`[Optimizer] 记忆作用域: scope=${config.scope}, sessionKey=${config.sessionKey || '(无)'}`);

    // 闲聊意图：跳过检索
    if (intent === 'chat') {
      console.log(`[Optimizer] 闲聊意图，跳过记忆检索`);
      return null;
    }

    const memoryDir = process.env.TDAI_MEMORY_DIR || path.join(openclawHome, "workspace", "memory");

    // ============================
    // P0: 时间关键词检测 + 向量库时间窗口优先（P1-3）
    // ============================
    const timeExpr = parseTimeExpression(userText);
    
    if (timeExpr) {
      console.log(`[Optimizer] 检测到时间关键词 "${timeExpr.keyword}", 启用时间窗口检索`);
      
      // P1-3: 优先从 l0_conversations 按真实 timestamp 检索
      const startMs = timeExpr.date.getTime();
      const endMs = startMs + timeExpr.windowHours * 3600 * 1000;
      const timeResults = await vectorSearch.searchByTimeWindow(startMs, endMs, config, 10);
      
      let windowContent: string | null = null;
      let windowSource = 'l0_conversations';
      
      if (timeResults.length > 0) {
        windowContent = timeResults
          .map(r => `[${new Date(r.timestamp || 0).toISOString()}] ${r.content}`)
          .join("\n");
        console.log(`[Optimizer] 向量库时间窗口命中 ${timeResults.length} 条`);
      } else {
        // P1-3: fallback 到 workspace/memory 文件直读（目录已停更时自然返回空）
        const fileRes = await extractTimeWindowContent(
          memoryDir,
          timeExpr.date,
          timeExpr.windowHours,
          timeExpr.keyword
        );
        if (fileRes && fileRes.content.length > 0) {
          windowContent = fileRes.content;
          windowSource = fileRes.source;
          console.log(`[Optimizer] 文件直读兜底命中, source=${fileRes.source}`);
        }
      }
      
      if (windowContent && windowContent.length > 50) {
        console.log(`[Optimizer] 时间窗口检索成功, source=${windowSource}`);
        
        // 构造记忆注入格式
        const memoryLine = `- [time-window|时间窗口直读] ${timeExpr.keyword}时段的讨论内容：\n${windowContent.substring(0, 500)}...`;
        
        const appendSystemContext = `<relevant-memories>\n${memoryLine}\n</relevant-memories>`;
        
        console.log(`[Optimizer] 注入时间窗口记忆 (${windowContent.length} chars)`);
        return appendSystemContext;
      } else {
        console.log(`[Optimizer] 时间窗口检索无结果, 降级到常规向量检索`);
      }
    }

    // 获取 query embedding
    const queryEmbedding = await vectorSearch.getEmbedding(userText);
    
    let qaResults: MemoryItem[] = [];
    let l1Results: MemoryItem[] = [];
    let ftsResults: MemoryItem[] = [];

    // hybrid 作用域需要更大候选池，保证当前会话优先后仍有足够结果
    const searchConfig = config.scope === 'hybrid'
      ? { ...config, maxResults: config.maxResults * 4 }
      : config;

    // [2026-08-28] 并行双路：向量(15=QA10+L1 5) + FTS5(6) → 候选池(≤21) → RRF → MMR top7
    // FTS5 不依赖 embedding，embedding 失败时天然兜底（无需 LIKE fallback）
    if (queryEmbedding) {
      [qaResults, l1Results, ftsResults] = await Promise.all([
        vectorSearch.searchQAVector(queryEmbedding, searchConfig, 10),
        vectorSearch.searchL1Vector(queryEmbedding, searchConfig, 5),
        vectorSearch.searchFts5(userText, searchConfig, 6),
      ]);
      console.log(`[Optimizer] 并行双路: 向量QA=${qaResults.length}, L1=${l1Results.length}, FTS5=${ftsResults.length}`);
    } else {
      [qaResults, l1Results, ftsResults] = await Promise.all([
        Promise.resolve([]),
        Promise.resolve([]),
        vectorSearch.searchFts5(userText, searchConfig, 6),
      ]);
      console.log(`[Optimizer] embedding 失败, FTS5 兜底: ${ftsResults.length} 条`);
    }

    // 合并并 RRF 重排（向量 + FTS5 多路融合）
    const allMemories = [...qaResults, ...l1Results, ...ftsResults];
    let reranked = rrfRerank(allMemories);

    // hybrid 作用域：当前会话记忆优先
    if (config.scope === 'hybrid' && config.sessionKey) {
      const current = reranked.filter(r => r.session_key === config.sessionKey);
      const others = reranked.filter(r => r.session_key !== config.sessionKey);
      reranked = [...current, ...others];
      console.log(`[Optimizer] hybrid 优先排序: 当前会话=${current.length}, 其他会话=${others.length}`);
    }

    if (reranked.length === 0) {
      console.log(`[Optimizer] 无结果，跳过注入`);
      return null;
    }

    // [2026-08-28] MMR 多样重排（替代 semanticDedup：RRF 后「相关+多样」贪心，省一次 embedding 调用）
    //  - mmr.enabled=false → 退化为原 semanticDedup（0.85 阈值语义去重）
    //  - hybrid 作用域 → 分组内各做 MMR，保持「当前会话优先」语义
    const mmrCfg = loadMmrConfig();
    let finalMemories: MemoryItem[];
    if (mmrCfg.enabled) {
      if (config.scope === 'hybrid' && config.sessionKey) {
        const current = reranked.filter(r => r.session_key === config.sessionKey);
        const others = reranked.filter(r => r.session_key !== config.sessionKey);
        const [mmrCurrent, mmrOthers] = await Promise.all([
          mmrRerankMemories(current, vectorSearch, config, mmrCfg),
          mmrRerankMemories(others, vectorSearch, config, mmrCfg),
        ]);
        finalMemories = [...mmrCurrent, ...mmrOthers].slice(0, config.maxResults);
        console.log(`[Optimizer] MMR(hybrid): 当前会话=${mmrCurrent.length}, 其他会话=${mmrOthers.length} → 注入${finalMemories.length}`);
      } else {
        const mmrOut = await mmrRerankMemories(reranked, vectorSearch, config, mmrCfg);
        finalMemories = mmrOut.slice(0, config.maxResults);
      }
      console.log(`[Optimizer] MMR 多样重排: ${reranked.length} → ${finalMemories.length} 条 (lambda=${mmrCfg.lambda}, pool=${mmrCfg.candidatePool})`);
    } else {
      // 语义去重（QA 和 L1 可能内容重复）
      const deduped = await semanticDedup(reranked, vectorSearch, 0.85);
      finalMemories = deduped.slice(0, config.maxResults);
    }

    if (finalMemories.length === 0) {
      console.log(`[Optimizer] 去重后无结果，跳过注入`);
      return null;
    }

    // ============================
    // RRF 调试输出：写入 JSON 文件供 AI 读取
    // ============================
    try {
      const debugInfo = {
        timestamp: new Date().toISOString(),
        intent,
        config: {
          maxResults: config.maxResults,
          scoreThreshold: config.scoreThreshold,
          scope: config.scope,
          sessionKey: config.sessionKey,
          qaDecayLambda: config.temporalDecay.qaDecayLambda,
          l1DecayLambda: config.temporalDecay.l1DecayLambda,
        },
        rawCounts: {
          qaVector: qaResults.length,
          l1Vector: l1Results.length,
          total: allMemories.length,
        },
        rrfSelected: finalMemories.map(r => ({
          record_id: r.record_id,
          type: r.type,
          source: r.source,
          score: Number(r.score?.toFixed(4)),
          content: r.content,
          session_key: r.session_key,
        })),
      };
      const fs = require('fs');
      fsSync.writeFileSync('/tmp/rrf-debug.json', JSON.stringify(debugInfo, null, 2), 'utf-8');
      console.log(`[Optimizer] RRF 调试信息已写入 /tmp/rrf-debug.json`);
    } catch (debugErr) {
      // 调试输出失败不影响主流程
    }

    const memoryLines = finalMemories.map(r => {
      const typeLabel = r.type === 'qa' ? '[qa|对话上下文]' : `[${r.type}|结构化记忆]`;
      return `- ${typeLabel} ${r.content.substring(0, 80)}...`;
    });

    // 统计 QA vs L1 比例
    const qaCount = finalMemories.filter(r => r.type === 'qa').length;
    const l1Count = finalMemories.filter(r => r.type !== 'qa').length;
    console.log(`[Optimizer] 最终注入 ${finalMemories.length} 条 (QA=${qaCount}, L1=${l1Count})`);

    const appendSystemContext = `<relevant-memories>\n${memoryLines.join("\n")}\n</relevant-memories>`;
    return appendSystemContext;
  
  }

  // before_dispatch: 异步预计算 (fire-and-forget, 不阻塞消息分发; 失败静默)
  // [FIX 2026-08-17] 挂载点 message_received → before_dispatch:
  //   message_received 属 auto-reply 子系统(dispatch-from-config), 对普通用户消息不触发且无 sessionKey;
  //   before_dispatch 带 content/sessionKey/channel(DingTalk 实证触发)。
  //   本 handler 不返回 handled, 不影响消息分发(认领式 hook 的非短路搭车)。
  api.on("before_dispatch", async (event: any, ctx: any) => {
    try {
      const sessionKey = extractSessionKey(ctx, event);
      if (shouldSkipSession(sessionKey)) return;
      const result = await computeRecall(event, ctx);
      if (result) { cacheSet(sessionKey, result); }
      console.log(`[Optimizer] before_dispatch 预计算完成 (session=${sessionKey}, ${(result || "null").length} chars)`);
    } catch (e) {
      console.log(`[Optimizer] before_dispatch 预计算失败(静默): ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  // before_prompt_build: 优先取缓存(秒回), miss 降级同步(行为等同现状, 无回退)
  api.on("before_prompt_build", async (event: any, ctx: any) => {
    const sessionKey = extractSessionKey(ctx, event);
    if (shouldSkipSession(sessionKey)) return;
    const cached = cacheGet(sessionKey);
    if (cached) {
      console.log(`[Optimizer] before_prompt_build 命中预计算缓存 (${cached.length} chars, session=${sessionKey}), 零阻塞`);
      return { appendSystemContext: cached };
    }
    console.log(`[Optimizer] before_prompt_build 缓存未命中, 降级同步计算`);
    const result = await computeRecall(event, ctx);
    if (result) cacheSet(sessionKey, result);
    return result ? { appendSystemContext: result } : undefined;
  });
  // ===== B3-1-INJECTED-END =====


  api.logger.info("[Optimizer] 统一检索插件注册完成");
}

export const openclaw = {
  id: "memory-tdai-optimizer",
  name: "TDAI Unified Optimizer",
  version: "2.1.0"
};
