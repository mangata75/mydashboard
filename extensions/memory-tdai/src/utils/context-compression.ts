/**
 * TDAI Context Compression Module
 * 
 * 集成到 before_prompt_build hook 的上下文压缩系统
 * 功能：
 * 1. 动态 Token 预算分配
 * 2. 智能上下文压缩
 * 3. 重要性评分 + 摘要生成
 */

import { createHash } from "node:crypto";

// ============================
// 类型定义
// ============================

interface TokenBudget {
  total: number;
  allocations: {
    systemPrompt: number;      // 系统提示
    memoryContext: number;     // 记忆上下文 (TDAI 注入)
    conversation: number;      // 对话历史
    userMessage: number;       // 当前用户消息
    reserve: number;          // 预留 (给模型响应)
  };
}

interface CompressionConfig {
  enabled: boolean;
  triggerThreshold: number;     // 触发压缩的 token 阈值 (比例)
  minReserveRatio: number;      // 最小预留比例
  strategy: "importance" | "recency" | "hybrid";
  preservePatterns: string[];   // 保留的关键模式
  maxCompressionRatio: number;  // 最大压缩比例
}

interface Message {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp?: string;
  importanceScore?: number;
}

interface ContextCompressionResult {
  originalTokens: number;
  compressedTokens: number;
  compressionRatio: number;
  messages: Message[];
  compressed: boolean;
  reason: string;
}

// ============================
// Token 估算器 (简化版 tiktoken)
// ============================

class TokenEstimator {
  // 简化的 token 估算：1 token ≈ 4 字符 (英文) 或 1 字符 (中文)
  static estimate(text: string): number {
    if (!text) return 0;
    
    let tokens = 0;
    for (const char of text) {
      // 中文字符
      if (/[\u4e00-\u9fa5]/.test(char)) {
        tokens += 1;
      } 
      // 英文单词字符
      else if (/[a-zA-Z]/.test(char)) {
        tokens += 0.25;  // 4 个字母 ≈ 1 token
      }
      // 数字和标点
      else {
        tokens += 0.5;
      }
    }
    
    // 加上消息格式的开销
    return Math.ceil(tokens + 4);
  }
  
  static estimateMessages(messages: Message[]): number {
    return messages.reduce((sum, m) => sum + this.estimate(m.content), 0);
  }
}

// ============================
// 动态 Token 预算分配器
// ============================

class DynamicTokenBudget {
  private modelConfigs: Record<string, { maxTokens: number; contextWindow: number }> = {
    "tc-code-latest": { maxTokens: 4096, contextWindow: 32000 },
    "hunyuan-2.0-instruct": { maxTokens: 4096, contextWindow: 32000 },
    "hunyuan-t1": { maxTokens: 8192, contextWindow: 64000 },
    "gpt-4": { maxTokens: 8192, contextWindow: 8192 },
    "gpt-4-turbo": { maxTokens: 4096, contextWindow: 128000 },
    "gpt-3.5-turbo": { maxTokens: 4096, contextWindow: 16385 },
  };
  
  /**
   * 根据任务类型分配 token 预算
   */
  allocateBudget(
    modelId: string,
    taskType: "chat" | "code" | "debug" | "analysis" | "planning",
    memoryCount: number
  ): TokenBudget {
    const config = this.modelConfigs[modelId] || { maxTokens: 4096, contextWindow: 32000 };
    const total = config.contextWindow;
    const reserve = config.maxTokens;  // 预留响应空间
    const available = total - reserve;
    
    // 根据任务类型调整分配
    switch (taskType) {
      case "code":
        return {
          total,
          allocations: {
            systemPrompt: Math.floor(available * 0.05),
            memoryContext: Math.floor(available * 0.15),
            conversation: Math.floor(available * 0.40),  // 代码任务需要更多上下文
            userMessage: Math.floor(available * 0.10),
            reserve
          }
        };
      case "debug":
        return {
          total,
          allocations: {
            systemPrompt: Math.floor(available * 0.05),
            memoryContext: Math.floor(available * 0.20),
            conversation: Math.floor(available * 0.50),  // 调试需要更多历史
            userMessage: Math.floor(available * 0.05),
            reserve
          }
        };
      case "planning":
        return {
          total,
          allocations: {
            systemPrompt: Math.floor(available * 0.10),
            memoryContext: Math.floor(available * 0.25),
            conversation: Math.floor(available * 0.30),
            userMessage: Math.floor(available * 0.15),
            reserve
          }
        };
      default:  // chat, analysis
        return {
          total,
          allocations: {
            systemPrompt: Math.floor(available * 0.05),
            memoryContext: Math.floor(available * 0.20),
            conversation: Math.floor(available * 0.40),
            userMessage: Math.floor(available * 0.10),
            reserve
          }
        };
    }
  }
  
  /**
   * 检测是否需要压缩
   */
  shouldCompress(currentTokens: number, budget: TokenBudget, config: CompressionConfig): {
    shouldCompress: boolean;
    reason: string;
    currentRatio: number;
  } {
    const totalBudget = budget.total - budget.allocations.reserve;
    const currentRatio = currentTokens / totalBudget;
    const threshold = config.triggerThreshold;
    
    if (currentRatio >= threshold) {
      return {
        shouldCompress: true,
        reason: `Token 使用率 ${(currentRatio * 100).toFixed(1)}% 超过阈值 ${(threshold * 100).toFixed(0)}%`,
        currentRatio
      };
    }
    
    return {
      shouldCompress: false,
      reason: `Token 使用率 ${(currentRatio * 100).toFixed(1)}% 正常`,
      currentRatio
    };
  }
}

// ============================
// 上下文压缩引擎
// ============================

class ContextCompressor {
  private config: CompressionConfig;
  
  constructor(config: CompressionConfig) {
    this.config = config;
  }
  
  /**
   * 计算消息重要性分数
   */
  private calculateImportance(message: Message): number {
    let score = 0;
    const content = message.content.toLowerCase();
    
    // 1. 角色权重
    if (message.role === "system") score += 10;
    if (message.role === "user") score += 5;
    if (message.role === "assistant") score += 3;
    
    // 2. 关键词权重
    const highPriorityKeywords = [
      "重要", "关键", "必须", "需要", "目标", "计划",
      "错误", "失败", "异常", "修复",
      "配置", "设置", "定义",
      "用户", "喜欢", "讨厌", "偏好"
    ];
    
    const mediumPriorityKeywords = [
      "建议", "推荐", "尝试", "测试",
      "分析", "结果", "总结"
    ];
    
    for (const kw of highPriorityKeywords) {
      if (content.includes(kw)) score += 3;
    }
    
    for (const kw of mediumPriorityKeywords) {
      if (content.includes(kw)) score += 1;
    }
    
    // 3. 保留模式匹配
    for (const pattern of this.config.preservePatterns) {
      if (new RegExp(pattern, "i").test(content)) {
        score += 5;
      }
    }
    
    // 4. 长度惩罚（太长的消息可能包含冗余信息）
    const length = content.length;
    if (length > 2000) score -= 2;
    if (length < 50) score -= 1;  // 太短的可能是无意义的
    
    return Math.max(0, score);
  }
  
  /**
   * 生成消息摘要
   */
  private summarize(message: Message, targetLength: number): string {
    const content = message.content;
    
    if (content.length <= targetLength) {
      return content;
    }
    
    // 简单摘要策略：提取关键句
    const sentences = content.split(/[.!?。！？]/);
    let summary = "";
    
    for (const sentence of sentences) {
      const trimmed = sentence.trim();
      if (!trimmed) continue;
      
      // 检查是否是关键句
      const isKeySentence = this.isKeySentence(trimmed);
      
      if (isKeySentence || summary.length + trimmed.length < targetLength) {
        summary += trimmed + ". ";
        if (summary.length >= targetLength * 0.8) break;
      }
    }
    
    return summary.trim() || content.substring(0, targetLength) + "...";
  }
  
  /**
   * 判断是否是关键句
   */
  private isKeySentence(sentence: string): boolean {
    const keyPatterns = [
      /(?:结论|总结|因此|所以|in conclusion|therefore|thus)/i,
      /(?:重要|关键|essential|important|critical|key)/i,
      /(?:决定|确定|decide|determine)/i,
      /(?:需要|必须|need|must|should|required)/i,
      /(?:建议|推荐|suggest|recommend|advise)/i,
    ];
    
    return keyPatterns.some(p => p.test(sentence));
  }
  
  /**
   * 执行压缩
   */
  compress(
    messages: Message[],
    targetTokens: number,
    strategy: CompressionConfig["strategy"]
  ): ContextCompressionResult {
    const originalTokens = TokenEstimator.estimateMessages(messages);
    
    if (originalTokens <= targetTokens) {
      return {
        originalTokens,
        compressedTokens: originalTokens,
        compressionRatio: 1,
        messages,
        compressed: false,
        reason: "Token 数在预算范围内，无需压缩"
      };
    }
    
    // 1. 计算重要性分数
    const scoredMessages = messages.map(m => ({
      ...m,
      importanceScore: this.calculateImportance(m)
    }));
    
    // 2. 根据策略排序
    let sortedMessages = scoredMessages;
    if (strategy === "importance" || strategy === "hybrid") {
      sortedMessages = scoredMessages.sort((a, b) => 
        (b.importanceScore || 0) - (a.importanceScore || 0)
      );
    } else if (strategy === "recency") {
      // 按时间戳排序（如果有）
      sortedMessages = scoredMessages.sort((a, b) => {
        const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
        const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
        return tb - ta;
      });
    }
    
    // 3. 选择和压缩消息
    const compressed: Message[] = [];
    let currentTokens = 0;
    
    for (const msg of sortedMessages) {
      const msgTokens = TokenEstimator.estimate(msg.content);
      
      // 高重要性消息优先保留完整
      if ((msg.importanceScore || 0) >= 8 && currentTokens + msgTokens <= targetTokens) {
        compressed.push(msg);
        currentTokens += msgTokens;
        continue;
      }
      
      // 中等重要性消息尝试压缩
      if ((msg.importanceScore || 0) >= 4) {
        const targetLength = Math.max(100, Math.floor(msg.content.length * 0.5));
        const summarized = this.summarize(msg, targetLength);
        const summarizedTokens = TokenEstimator.estimate(summarized);
        
        if (currentTokens + summarizedTokens <= targetTokens) {
          compressed.push({
            ...msg,
            content: summarized
          });
          currentTokens += summarizedTokens;
        }
        continue;
      }
      
      // 低重要性消息：如果空间不够则丢弃
      if (currentTokens + msgTokens <= targetTokens) {
        compressed.push(msg);
        currentTokens += msgTokens;
      }
    }
    
    // 4. 按原始顺序重建
    const originalOrder = compressed.sort((a, b) => {
      const ia = messages.findIndex(m => m.content === a.content);
      const ib = messages.findIndex(m => m.content === b.content);
      return ia - ib;
    });
    
    return {
      originalTokens,
      compressedTokens: currentTokens,
      compressionRatio: currentTokens / originalTokens,
      messages: originalOrder,
      compressed: true,
      reason: `从 ${originalTokens} tokens 压缩到 ${currentTokens} tokens`
    };
  }
}

// ============================
// TDAI Hook 集成
// ============================

class TDAIContextManager {
  private budgetAllocator: DynamicTokenBudget;
  private compressor: ContextCompressor;
  private logger?: {
    debug?: (msg: string) => void;
    info: (msg: string) => void;
    warn: (msg: string) => void;
  };
  
  constructor(
    compressionConfig: CompressionConfig,
    logger?: TDAIContextManager["logger"]
  ) {
    this.budgetAllocator = new DynamicTokenBudget();
    this.compressor = new ContextCompressor(compressionConfig);
    this.logger = logger;
  }
  
  /**
   * 主入口：在 before_prompt_build 中调用
   */
  processContext(
    event: {
      userMessage?: { content: string; role: string };
      memories?: any[];
      conversationHistory?: Message[];
      systemPrompt?: string;
    },
    config: {
      modelId: string;
      taskType: "chat" | "code" | "debug" | "analysis" | "planning";
      maxCompressionRatio: number;
    }
  ): ContextCompressionResult {
    const { modelId, taskType, maxCompressionRatio } = config;
    
    // 1. 分配预算
    const memoryCount = event.memories?.length || 0;
    const budget = this.budgetAllocator.allocateBudget(modelId, taskType, memoryCount);
    
    this.logger?.debug?.(`[ContextManager] Budget allocated: ${JSON.stringify(budget)}`);
    
    // 2. 准备消息列表
    const messages: Message[] = [];
    
    // 系统提示
    if (event.systemPrompt) {
      messages.push({
        role: "system",
        content: event.systemPrompt
      });
    }
    
    // TDAI 记忆
    if (event.memories) {
      for (const mem of event.memories) {
        messages.push({
          role: "system",
          content: `[Memory] ${mem.content || mem.text || ""}`
        });
      }
    }
    
    // 对话历史
    if (event.conversationHistory) {
      messages.push(...event.conversationHistory);
    }
    
    // 当前用户消息
    if (event.userMessage) {
      messages.push({
        role: "user",
        content: event.userMessage.content
      });
    }
    
    // 3. 计算当前 token 数
    const currentTokens = TokenEstimator.estimateMessages(messages);
    
    // 4. 检查是否需要压缩
    const compressionConfig: CompressionConfig = {
      enabled: true,
      triggerThreshold: 0.8,
      minReserveRatio: 0.1,
      strategy: "hybrid",
      preservePatterns: ["用户", "重要", "关键", "目标"],
      maxCompressionRatio
    };
    
    const { shouldCompress, reason, currentRatio } = this.budgetAllocator.shouldCompress(
      currentTokens,
      budget,
      compressionConfig
    );
    
    this.logger?.info?.(`[ContextManager] Token usage: ${(currentRatio * 100).toFixed(1)}% - ${reason}`);
    
    // 5. 执行压缩
    if (shouldCompress) {
      const targetTokens = Math.floor((budget.total - budget.allocations.reserve) * 0.85);
      const result = this.compressor.compress(messages, targetTokens, compressionConfig.strategy);
      
      this.logger?.info?.(
        `[ContextManager] Compressed: ${result.originalTokens} → ${result.compressedTokens} tokens ` +
        `(${((1 - result.compressionRatio) * 100).toFixed(1)}% saved)`
      );
      
      return result;
    }
    
    // 无需压缩
    return {
      originalTokens: currentTokens,
      compressedTokens: currentTokens,
      compressionRatio: 1,
      messages,
      compressed: false,
      reason
    };
  }
}

// ============================
// 导出
// ============================

export {
  TokenEstimator,
  DynamicTokenBudget,
  ContextCompressor,
  TDAIContextManager,
  type TokenBudget,
  type CompressionConfig,
  type Message,
  type ContextCompressionResult
};