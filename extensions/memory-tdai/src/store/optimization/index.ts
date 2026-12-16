/**
 * TDAI 优化管理器 - 整合 Bridge 功能
 */

import { tfidfSearch } from "./tfidf.js";
import { promptCache, type CacheMetrics } from "./prompt-cache.js";
import type { TfidfSearchResult } from "./tfidf.js";

export interface OptimizationResult {
  tfidfResults: TfidfSearchResult[];
  cacheStatus: {
    enabled: boolean;
    hitRate: number;
    tokensSaved: number;
    metrics: CacheMetrics;
  };
}

export class TDAIOptimizationEngine {
  private initialized: boolean = false;
  private dataDir: string = "/root/.openclaw/memory-tdai";

  /**
   * 初始化优化引擎
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    // 初始化 TF-IDF 搜索引擎
    try {
      await tfidfSearch.initialize(`${this.dataDir}/vectors.db`);
      console.log(`[TDAI-Optimizer] TF-IDF 索引已加载: ${tfidfSearch.getDocCount()} 条文档`);
    } catch (err) {
      console.warn(`[TDAI-Optimizer] TF-IDF 初始化失败: ${err}`);
    }

    this.initialized = true;
  }

  /**
   * 执行优化召回（替代 Bridge 的 recall）
   */
  async optimizeRecall(query: string): Promise<OptimizationResult> {
    if (!this.initialized) {
      await this.initialize();
    }

    // 1. TF-IDF 语义搜索
    const tfidfResults = tfidfSearch.search(query, 5);

    // 2. Prompt 缓存检查
    const { hash } = promptCache.getStaticContentHash();
    promptCache.checkCache(hash); // 统计缓存命中率

    return {
      tfidfResults,
      cacheStatus: promptCache.getCacheStatus()
    };
  }

  /**
   * 获取统计信息
   */
  getStats(): {
    tfidfDocCount: number;
    cacheStatus: ReturnType<typeof promptCache.getCacheStatus>;
    sessionActive: boolean;
  } {
    return {
      tfidfDocCount: tfidfSearch.getDocCount(),
      cacheStatus: promptCache.getCacheStatus(),
      sessionActive: this.initialized
    };
  }
}

// 导出单例
export const optimizer = new TDAIOptimizationEngine();
export { tfidfSearch, promptCache };
export type { TfidfSearchResult };
