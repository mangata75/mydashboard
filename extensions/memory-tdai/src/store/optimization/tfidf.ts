/**
 * TF-IDF 语义搜索模块 - 从 Bridge 移植
 * 纯 TypeScript 实现，无需外部依赖
 */

export interface TfidfSearchResult {
  record_id: string;
  content: string;
  type: string;
  priority: number;
  score: number;
}

export class TfidfSearchEngine {
  private vocab: Map<string, number> = new Map();
  private idf: Map<number, number> = new Map();
  private documents: Map<string, { content: string; vector: number[] }> = new Map();
  private maxFeatures: number = 500;
  private initialized: boolean = false;

  /**
   * 初始化：从 vectors.db 加载 L1 记忆构建索引
   */
  async initialize(dbPath: string): Promise<void> {
    // 动态导入 sqlite
    const sqlite = await import("node:sqlite");
    const db = sqlite.openSync(dbPath);
    
    // 读取所有 L1 记录
    const stmt = db.prepare("SELECT record_id, content, type, priority FROM l1_records WHERE content IS NOT NULL");
    const rows = stmt.all() as any[];
    
    if (rows.length === 0) {
      this.initialized = true;
      return;
    }

    // 分词并构建词汇表
    const texts = rows.map(r => r.content);
    this.buildVocabulary(texts);

    // 为每个文档生成向量
    for (const row of rows) {
      const vector = this.transformOne(row.content);
      this.documents.set(row.record_id, {
        content: row.content,
        vector
      });
    }

    this.initialized = true;
  }

  /**
   * 简单分词：中文字 2-gram + 英文按空格
   */
  private tokenize(text: string): string[] {
    const tokens: string[] = [];
    
    // 预处理
    const cleaned = text.toLowerCase().replace(/[^\u4e00-\u9fa5a-zA-Z0-9\s]/g, ' ');
    
    // 英文按空格分词
    const englishWords = cleaned.split(/\s+/).filter(w => w.length >= 2);
    tokens.push(...englishWords);
    
    // 中文 2-gram
    const chinese = cleaned.match(/[\u4e00-\u9fa5]+/g) || [];
    for (const word of chinese) {
      for (let i = 0; i < word.length - 1; i++) {
        tokens.push(word.substring(i, i + 2));
      }
    }
    
    return [...new Set(tokens)]; // 去重
  }

  /**
   * 构建词汇表和 IDF
   */
  private buildVocabulary(texts: string[]): void {
    const wordDocCount = new Map<string, number>();
    const docCount = texts.length;

    // 统计每个词出现的文档数
    for (const text of texts) {
      const tokens = new Set(this.tokenize(text));
      for (const token of tokens) {
        wordDocCount.set(token, (wordDocCount.get(token) || 0) + 1);
      }
    }

    // 取最常见的词
    const sorted = [...wordDocCount.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, this.maxFeatures);

    // 构建词汇表和 IDF
    sorted.forEach(([word, df], idx) => {
      this.vocab.set(word, idx);
      // IDF: log((N + 1) / (df + 1)) + 1
      this.idf.set(idx, Math.log((docCount + 1) / (df + 1)) + 1);
    });
  }

  /**
   * 将文本转为向量
   */
  private transformOne(text: string): number[] {
    const tokens = this.tokenize(text);
    const wordCount = new Map<string, number>();
    
    for (const token of tokens) {
      wordCount.set(token, (wordCount.get(token) || 0) + 1);
    }

    // 构建 TF-IDF 向量
    const vector = new Array(this.vocab.size).fill(0);
    let totalTokens = tokens.length;

    for (const [token, count] of wordCount.entries()) {
      const idx = this.vocab.get(token);
      if (idx !== undefined) {
        const tf = count / totalTokens;
        const idf = this.idf.get(idx) || 1;
        vector[idx] = tf * idf;
      }
    }

    // 归一化
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
    if (norm > 0) {
      return vector.map(v => v / norm);
    }
    return vector;
  }

  /**
   * 搜索相似记忆
   */
  search(query: string, topK: number = 5): TfidfSearchResult[] {
    if (!this.initialized || this.documents.size === 0) {
      return [];
    }

    // 查询向量
    const queryVector = this.transformOne(query);

    // 计算余弦相似度
    const results: TfidfSearchResult[] = [];

    for (const [record_id, doc] of this.documents.entries()) {
      const score = this.cosineSimilarity(queryVector, doc.vector);
      if (score > 0.01) { // 最低阈值
        results.push({
          record_id,
          content: doc.content,
          type: 'search',
          priority: 50,
          score
        });
      }
    }

    // 排序返回 topK
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, topK);
  }

  /**
   * 余弦相似度
   */
  private cosineSimilarity(a: number[], b: number[]): number {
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

  /**
   * 检查是否已初始化
   */
  isReady(): boolean {
    return this.initialized;
  }

  /**
   * 获取索引中的文档数
   */
  getDocCount(): number {
    return this.documents.size;
  }
}

// 导出单例
export const tfidfSearch = new TfidfSearchEngine();
