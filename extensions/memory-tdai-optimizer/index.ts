/** Read-only candidate provider. No prompt mutation or historical text cache. */
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";

import fsSync from "node:fs"; // 同步 API（P0-1: 读取 openclaw.json 配置用，fs/promises 无同步方法）
import path from "node:path";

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
  if (/^(你好|哈哈+|不错|好的?|谢谢|嗯+|哦+|收到|ok|hello|hi|thanks)[!！。,.，~\s]*$/i.test(query)) return 'chat';

  return 'default';
}

/**
 * 根据意图调整检索配置
 */
function adjustConfigByIntent(intent: IntentType, baseConfig: RecallConfig): RecallConfig {
  const adjusted = { ...baseConfig, temporalDecay: {...baseConfig.temporalDecay} };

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
  allowed?: string[];
  maxResults: number;
  scoreThreshold: number;
  cronFilter: boolean;
  /** 记忆召回作用域：global=授权组 / session=仅当前会话 / hybrid=本会话优先+授权组补充 */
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


function isSessionAllowed(key: string | undefined, config: RecallConfig): boolean {
  return !!key && !!config.sessionKey && (key === config.sessionKey ||
    (config.scope !== "session" && !!config.allowed?.includes(key)));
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
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) return 0;
  if (lambda <= 0) return score;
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
  return tokens.slice(0,24).map(t => `"${t.replace(/"/g, '""')}"`).join(" OR ");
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

  // Query vector caching only. No cached evidence or prompt text.
  private embedCache = new Map<string, { vec: Float32Array; ts: number }>();
  private embedCacheTTL = 120000;

  constructor(embedConfig?: { baseUrl?: string; model?: string; apiKey?: string; dimensions?: number }) {
    if (embedConfig?.baseUrl) this.embedConfig.baseUrl = embedConfig.baseUrl;
    if (embedConfig?.model) this.embedConfig.model = embedConfig.model;
    if (embedConfig?.apiKey) this.embedConfig.apiKey = embedConfig.apiKey;
    if (embedConfig?.dimensions) this.dimensions = embedConfig.dimensions;
  }

  configure(ttl: number) { this.embedCacheTTL = ttl; }
  async initialize(dbPath: string): Promise<void> {
    try {
      // P0-1: 动态解析 memory-tdai 的 node_modules（env 指定 > 相对路径 > 绝对路径兜底）
      const Database = loadTdaiModule('better-sqlite3');
      // 使用只读模式，避免与 TDAI 的写连接冲突
      this.db = new Database(dbPath, { readonly: true, fileMustExist: true });

      // 设置 读取锁等待上限 35 ms
      this.db.exec("PRAGMA busy_timeout = 35");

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
   * 调用 Embedding Server 获取 embedding（带缓存）
   */
  async getEmbedding(text: string): Promise<Float32Array | null> {
    // P0-2: 先查缓存
    const hit = this.embedCache.get(text);
    if (hit && Date.now() - hit.ts < this.embedCacheTTL) {
      return hit.vec;
    }
    try {
      const response = await fetch(this.embedConfig.baseUrl + "/embeddings", {
        method: "POST", signal: AbortSignal.timeout(1200),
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
        console.log(`[Optimizer] Embedding 请求失败: ${response.status}`);
        return null;
      }

      const data = await response.json() as { data?: Array<{ embedding?: number[] }> };
      if (data.data?.[0]?.embedding && Array.isArray(data.data[0].embedding)) {
        const vec = new Float32Array(data.data[0].embedding);
        if (vec.length !== this.dimensions) return null;
        if (!this.embedCacheTTL) return vec;
        if (this.embedCache.size >= 64) this.embedCache.delete(this.embedCache.keys().next().value!);
        this.embedCache.set(text, { vec, ts: Date.now() });
        return vec;
      }
      return null;
    } catch (e) {
      console.log(`[Optimizer] Embedding 获取错误: ${e}`);
      return null;
    }
  }

  ready() { return !!this.db && this.initialized; }

  // Reuse the vector stored with the record, including FTS hits. Never re-embed a candidate.
  localVector(item: MemoryItem) {
    if (!this.vecLoaded) return;
    const [table,id] = item.source === "qa_vec" ? ["qa_vec","qa_id"] :
      item.source === "fts5_l0" ? ["l0_vec","record_id"] : ["l1_vec","record_id"];
    try {
      const blob = this.db.prepare("SELECT embedding FROM "+table+" WHERE "+id+"=?").get(item.record_id)?.embedding;
      if (blob && blob.byteLength === this.dimensions*4) {
        return new Float32Array(blob.buffer.slice(blob.byteOffset,blob.byteOffset+blob.byteLength));
      }
    } catch { /* Missing vector: preserve lexical relevance. */ }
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
        WHERE v.embedding MATCH ? AND v.k = ? AND p.status = 'active' AND p.q_timestamp > 0 AND p.session_key IS NOT NULL
        ORDER BY v.distance ASC
        LIMIT 96
      `;

      const rows = this.db.prepare(sql).all(
        Buffer.from(queryEmbedding.buffer),
        96
      ) as any[];

      let results: MemoryItem[] = rows
        .filter(r => !config.cronFilter || !isCronSession(r.session_key))
        .filter(r => isSessionAllowed(r.session_key, config))
        .map(r => {
          // distance 是余弦距离，转换为相似度
          const score = Number.isFinite(r.distance) ? 1.0 - r.distance : 0;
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
              r.score ?? 0,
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
        JOIN tdai_current_v52 r ON v.record_id = r.record_id
        WHERE v.embedding MATCH ? AND v.k = ?
        ORDER BY v.distance ASC
        LIMIT 96
      `;

      const rows = this.db.prepare(sql).all(
        Buffer.from(queryEmbedding.buffer),
        96
      ) as any[];

      let results: MemoryItem[] = rows
        .filter(r => !config.cronFilter || !isCronSession(r.session_key))
        .filter(r => isSessionAllowed(r.session_key, config))
        .filter(r => r.type !== 'persona')
        .map(r => {
          const score = Number.isFinite(r.distance) ? 1.0 - r.distance : 0;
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
              r.score ?? 0,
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
          AND session_key IN (${config.allowed!.map(() => '?').join(',')})
          AND role IN ('user','assistant')
        ORDER BY timestamp DESC
        LIMIT ?
      `).all(startMs, endMs, ...config.allowed!, limit) as any[];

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
        SELECT r.record_id, r.content, r.type, r.priority, r.session_key, r.timestamp_start, bm25(l1_fts) AS rank
        FROM l1_fts JOIN tdai_current_v52 r ON r.record_id=l1_fts.record_id
        WHERE l1_fts MATCH ? AND r.type != 'persona'

          AND r.session_key IN (${config.allowed!.map(() => '?').join(',')})
        ORDER BY rank
        LIMIT ?
      `).all(ftsQuery, ...config.allowed!, half) as any[];

      // L0 对话原文（原文列 message_text_original）
      const l0Rows = this.db.prepare(`
        SELECT r.record_id, r.message_text AS content, r.session_key, r.timestamp, bm25(l0_fts) AS rank
        FROM l0_fts JOIN l0_conversations r ON r.record_id=l0_fts.record_id
        WHERE l0_fts MATCH ? AND r.role IN ('user','assistant')
          AND r.session_key IN (${config.allowed!.map(() => '?').join(',')})
        ORDER BY rank
        LIMIT ?
      `).all(ftsQuery, ...config.allowed!, half) as any[];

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
//   - 向量读取本地 sqlite-vec，不调用外部服务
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

// Runtime contract: the optimizer supplies evidence, never a second system prompt.
type Scope = { session: string; mode: RecallConfig["scope"]; allowed: string[] };
const providerSlot = Symbol.for("tdai.candidates.v5");
const runtimeSlot = Symbol.for("tdai.vector-runtime.v5");
type Runtime = { search: VectorSearch; path: string; inflight: Map<string, Promise<Float32Array | null>> };

function timeWindow(text: string, now = new Date()) {
  if (!/昨天|昨日|今天|前天|上周|最近|这几天|上午|下午|晚上|凌晨|今晚|早上/.test(text)) return;
  if (!/聊|说|讨论|记录|历史|做了|提到|回顾|回忆|进度|提过|决定|查一下|做过/.test(text)) return;
  const from = new Date(now);
  from.setHours(0,0,0,0);
  if (/上周/.test(text)) {
    from.setDate(from.getDate() - (from.getDay()+6)%7 - 7);
    return [from.getTime(), from.getTime()+7*86400000];
  }
  if (/最近|这几天/.test(text)) return [now.getTime()-7*86400000,now.getTime()+1];
  from.setDate(from.getDate() - (/前天/.test(text) ? 2 : /昨天|昨日/.test(text) ? 1 : 0));
  const hour = /凌晨/.test(text) ? 0 : /早上|上午/.test(text) ? 6 :
    /下午/.test(text) ? 12 : /晚上|今晚/.test(text) ? 18 : -1;
  if (hour >= 0) from.setHours(hour);
  return [from.getTime(), from.getTime() + (hour >= 0 ? 6 : 24)*3600000];
}

export default function register(api: OpenClawPluginApi) {
  const options = (api as any).pluginConfig ?? {};
  if (options.enabled === false) {
    Reflect.deleteProperty(globalThis,providerSlot);
    return;
  }
  const home = process.env.OPENCLAW_HOME || "/root/.openclaw";
  const dbPath = process.env.TDAI_VECTORS_DB || path.join(home,"memory-tdai","vectors.db");
  let rt = Reflect.get(globalThis, runtimeSlot) as Runtime;
  if (!rt || rt.path !== dbPath || !rt.search.ready()) {
    rt = { path: dbPath, search: new VectorSearch(tryReadEmbedConfig(api)), inflight: new Map() };
    void rt.search.initialize(dbPath);
    Reflect.set(globalThis,runtimeSlot,rt);
  }
  const search = rt.search;
  search.configure(options.cacheEnabled === false ? 0 : Math.min(300000,Number(options.recallTtlMs) || 120000));
  const mmr = loadMmrConfig();
  const queryFor = (text: string) => sanitizeText(text).slice(-1500);
  function embedding(text: string) {
    const running = rt.inflight.get(text);
    if (running) return running;
    if (rt.inflight.size >= 6) return Promise.resolve(null);
    const work = search.getEmbedding(text).finally(() => rt.inflight.delete(text));
    rt.inflight.set(text,work);
    return work;
  }

  // Cache only a query vector. No result is ever reused by session alone.
  api.on("before_dispatch", (event: any, ctx: any) => {
    const key = ctx?.sessionKey || event?.sessionKey;
    if (!key || /:cron:|:subagent:|^temp:|:memory-/.test(key)) return;
    const text = queryFor(String(event?.content || event?.prompt || ""));
    if (options.cacheEnabled !== false && text && detectIntent(text) !== "chat" && !timeWindow(text)) void embedding(text);
  });

  async function retrieve(raw: string, scope: Scope): Promise<MemoryItem[]> {
    const t = Date.now();
    const text = queryFor(raw);
    if (!text || !scope.session || !scope.allowed.includes(scope.session) || !search.ready()) return [];
    const intent = detectIntent(text);
    if (intent === "chat") return [];
    const cfg = adjustConfigByIntent(intent,defaultConfig);
    cfg.sessionKey = scope.session;
    cfg.scope = scope.mode;
    cfg.allowed = scope.allowed;
    const window = timeWindow(text);
    if (window) {
      const rows = await search.searchByTimeWindow(window[0],window[1],cfg,8);
      // A precise historical question must never silently switch to another day.
      return rows;
    }
    const pending = embedding(text);
    const lexical = options.tfidfEnabled === false ? [] : await search.searchFts5(text,cfg,10);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const vec = await Promise.race([pending,new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), Math.max(0, 280-(Date.now()-t)));
    })]);
    clearTimeout(timer);
    const [qa,l1] = vec ? await Promise.all([
      search.searchQAVector(vec,cfg,10),search.searchL1Vector(vec,cfg,8)
    ]) : [[],[]];
    const pool = rrfRerank([...l1,...qa,...lexical]);
    const max = Math.min(7,mmr.topN,cfg.maxResults);
    const select = (items: MemoryItem[]) => {
      const unique = [...new Map(items.map(m => [m.content.trim(),m])).values()].slice(0,mmr.candidatePool);
      if (!mmr.enabled || unique.length <= max) return unique.slice(0,max);
      const best = unique[0]?.score || 1;
      return mmrSelect(unique.map(item => ({item,rel:(item.score || 0)/best,vector:search.localVector(item)})),
        mmr.lambda,max).map(x => x.item);
    };
    const rows = scope.mode === "hybrid" ?
      [...select(pool.filter(m => m.session_key === scope.session)),...select(pool.filter(m => m.session_key !== scope.session))].slice(0,max)
      : select(pool);
    api.logger.info("[tdai-v5] scope="+scope.mode+" vec="+Number(!!vec)+" qa="+qa.length+" l1="+l1.length+
      " fts="+lexical.length+" selected="+rows.length+" ms="+(Date.now()-t));
    return rows;
  }
  Reflect.set(globalThis,providerSlot,retrieve);
  api.logger.info("[tdai-v5] candidate provider ready="+search.ready());
}

export const openclaw = { id: "memory-tdai-optimizer", name: "TDAI candidate provider", version: "2.2.0" };
