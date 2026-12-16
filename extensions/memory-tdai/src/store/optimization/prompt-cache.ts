/**
 * Prompt 缓存模块 - 从 Bridge 移植
 * 自动识别静态内容并应用缓存
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export interface CacheEntry {
  cacheKey: string;
  staticContent: string;
  hitCount: number;
  tokensSaved: number;
  lastUsed: string;
}

export interface CacheMetrics {
  totalRequests: number;
  cacheHits: number;
  cacheMisses: number;
  totalTokensSaved: number;
  hitRate: number;
}

export class PromptCacheManager {
  private cache: Map<string, CacheEntry> = new Map();
  private staticFiles: string[] = [
    "/root/.openclaw/workspace/AGENTS.md",
    "/root/.openclaw/workspace/SOUL.md",
    "/root/.openclaw/workspace/IDENTITY.md",
    "/root/.openclaw/workspace/USER.md",
    "/root/.openclaw/workspace/TOOLS.md",
    "/root/.openclaw/workspace/MEMORY.md",
  ];
  
  private metrics: CacheMetrics = {
    totalRequests: 0,
    cacheHits: 0,
    cacheMisses: 0,
    totalTokensSaved: 0,
    hitRate: 0
  };

  /**
   * 计算静态内容的 hash
   */
  private computeHash(content: string): string {
    return createHash("sha256").update(content).digest("hex");
  }

  /**
   * 读取并计算静态内容 hash
   */
  getStaticContentHash(): { hash: string; content: string } {
    const contents: string[] = [];
    
    for (const file of this.staticFiles) {
      try {
        const content = readFileSync(file, "utf-8");
        contents.push(content);
      } catch {
        // 文件不存在，跳过
      }
    }

    const combined = contents.join("\n---\n");
    return {
      hash: this.computeHash(combined),
      content: combined
    };
  }

  /**
   * 检查缓存
   */
  checkCache(contextHash: string): { hit: boolean; tokensSaved: number } {
    this.metrics.totalRequests++;
    
    const entry = this.cache.get(contextHash);
    
    if (entry) {
      this.metrics.cacheHits++;
      this.metrics.totalTokensSaved += entry.tokensSaved;
      entry.hitCount++;
      entry.lastUsed = new Date().toISOString();
      
      this.updateHitRate();
      
      return { hit: true, tokensSaved: entry.tokensSaved };
    }
    
    this.metrics.cacheMisses++;
    this.updateHitRate();
    
    return { hit: false, tokensSaved: 0 };
  }

  /**
   * 更新缓存（首次请求）
   */
  updateCache(contextHash: string, staticContent: string, tokensSaved: number): void {
    const entry: CacheEntry = {
      cacheKey: contextHash,
      staticContent,
      hitCount: 1,
      tokensSaved,
      lastUsed: new Date().toISOString()
    };
    
    this.cache.set(contextHash, entry);
  }

  /**
   * 估算静态内容 token 数（简单估算：4 字符 = 1 token）
   */
  estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  /**
   * 获取缓存状态
   */
  getCacheStatus(): { enabled: boolean; hitRate: number; tokensSaved: number; metrics: CacheMetrics } {
    return {
      enabled: true,
      hitRate: this.metrics.hitRate,
      tokensSaved: this.metrics.totalTokensSaved,
      metrics: { ...this.metrics }
    };
  }

  /**
   * 更新命中率
   */
  private updateHitRate(): void {
    if (this.metrics.totalRequests > 0) {
      this.metrics.hitRate = Math.round((this.metrics.cacheHits / this.metrics.totalRequests) * 1000) / 10;
    }
  }

  /**
   * 获取缓存统计
   */
  getMetrics(): CacheMetrics {
    return { ...this.metrics };
  }
}

// 导出单例
export const promptCache = new PromptCacheManager();
