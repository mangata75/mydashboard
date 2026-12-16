/**
 * Context Manager - 步骤间上下文传递
 * 
 * 功能：
 * 1. 在步骤间传递上下文
 * 2. 复用现有压缩模块
 * 3. 依赖结果注入到后续步骤参数
 */

import { TaskNode, TaskResult, TaskStatus } from './task-graph.js';
import { ContextCompressor, TokenEstimator, CompressionConfig } from '../utils/context-compression.js';

// ============================
// 类型定义
// ============================

/** 上下文项 */
export interface ContextItem {
  /** 来源步骤 ID */
  sourceStep: string;
  /** 内容类型 */
  type: 'output' | 'error' | 'metadata';
  /** 内容 */
  content: any;
  /** 时间戳 */
  timestamp: number;
  /** 重要性分数 */
  importance: number;
}

/** 上下文 */
export interface StepContext {
  /** 步骤 ID */
  stepId: string;
  /** 上下文项列表 */
  items: ContextItem[];
  /** 预估 token 数 */
  estimatedTokens: number;
}

/** 上下文管理配置 */
export interface ContextManagerConfig {
  /** 最大上下文 token 数 */
  maxTokens: number;
  /** 触发压缩的阈值比例 */
  compressionThreshold: number;
  /** 保留的高重要性项数 */
  keepTopN: number;
  /** 是否启用压缩 */
  enableCompression: boolean;
}

// ============================
// ContextManager 类
// ============================

export class ContextManager {
  private config: ContextManagerConfig;
  private stepContexts: Map<string, StepContext> = new Map();
  private globalContext: ContextItem[] = [];
  private compressor?: ContextCompressor;

  constructor(config: Partial<ContextManagerConfig> = {}) {
    this.config = {
      maxTokens: config.maxTokens || 8000,
      compressionThreshold: config.compressionThreshold || 0.8,
      keepTopN: config.keepTopN || 10,
      enableCompression: config.enableCompression !== false
    };

    // 初始化压缩器
    if (this.config.enableCompression) {
      const compressionConfig: CompressionConfig = {
        enabled: true,
        triggerThreshold: this.config.compressionThreshold,
        minReserveRatio: 0.1,
        strategy: 'hybrid',
        preservePatterns: ['用户', '重要', '关键', '目标'],
        maxCompressionRatio: 0.5
      };
      this.compressor = new ContextCompressor(compressionConfig);
    }
  }

  /**
   * 添加步骤结果到上下文
   */
  addStepResult(stepId: string, result: TaskResult): void {
    const item: ContextItem = {
      sourceStep: stepId,
      type: result.status === 'failed' ? 'error' : 'output',
      content: result.output || result.error?.message,
      timestamp: result.endTime || Date.now(),
      importance: this.calculateImportance(result)
    };

    // 添加到步骤本地上下文
    if (!this.stepContexts.has(stepId)) {
      this.stepContexts.set(stepId, {
        stepId,
        items: [],
        estimatedTokens: 0
      });
    }

    const stepContext = this.stepContexts.get(stepId)!;
    stepContext.items.push(item);
    stepContext.estimatedTokens += TokenEstimator.estimate(
      JSON.stringify(item.content)
    );

    // 添加到全局上下文
    this.globalContext.push(item);

    // 检查是否需要压缩
    this.checkAndCompress();
  }

  /**
   * 获取依赖步骤的输出
   */
  getDependencyOutputs(dependencies: string[]): Record<string, any> {
    const outputs: Record<string, any> = {};

    for (const depId of dependencies) {
      const stepContext = this.stepContexts.get(depId);
      if (stepContext && stepContext.items.length > 0) {
        // 获取最近的输出
        const outputItem = stepContext.items.find(i => i.type === 'output');
        if (outputItem) {
          outputs[depId] = outputItem.content;
        }
      }
    }

    return outputs;
  }

  /**
   * 注入依赖结果到参数
   */
  injectDependencies(params: Record<string, any>, dependencies: string[]): Record<string, any> {
    const injectedParams = { ...params };
    const depOutputs = this.getDependencyOutputs(dependencies);

    // 注入 _dependencies
    injectedParams._dependencies = depOutputs;

    // 注入单独的依赖输出
    for (const [depId, output] of Object.entries(depOutputs)) {
      injectedParams[`_${depId}_output`] = output;
    }

    // 处理参数中的依赖引用
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string' && value.startsWith('${') && value.endsWith('}')) {
        const ref = value.slice(2, -1);
        if (depOutputs[ref]) {
          injectedParams[key] = depOutputs[ref];
        }
      }
    }

    return injectedParams;
  }

  /**
   * 获取全局上下文摘要
   */
  getGlobalContextSummary(): string {
    const recentItems = this.globalContext
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, this.config.keepTopN);

    return recentItems
      .filter(item => item.type === 'output')
      .map(item => `[${item.sourceStep}]: ${JSON.stringify(item.content).slice(0, 100)}`)
      .join('\n');
  }

  /**
   * 计算结果的重要性分数
   */
  private calculateImportance(result: TaskResult): number {
    let score = 0;

    // 基于状态
    switch (result.status) {
      case 'completed':
        score += 5;
        break;
      case 'failed':
        score += 3;
        break;
      case 'skipped':
        score += 1;
        break;
    }

    // 基于输出大小
    const outputSize = JSON.stringify(result.output || '').length;
    if (outputSize > 1000) score += 2;
    if (outputSize > 5000) score += 1;

    // 基于错误
    if (result.error) score += 2;

    return score;
  }

  /**
   * 检查并执行压缩
   */
  private checkAndCompress(): void {
    const totalTokens = this.globalContext.reduce(
      (sum, item) => sum + TokenEstimator.estimate(JSON.stringify(item.content)),
      0
    );

    if (totalTokens > this.config.maxTokens * this.config.compressionThreshold) {
      this.compress();
    }
  }

  /**
   * 执行压缩
   */
  private compress(): void {
    if (!this.compressor || this.globalContext.length === 0) {
      return;
    }

    // 转换为消息格式
    const messages = this.globalContext.map(item => ({
      role: item.type === 'error' ? 'system' : 'assistant',
      content: JSON.stringify(item.content),
      timestamp: new Date(item.timestamp).toISOString(),
      importanceScore: item.importance
    }));

    // 使用压缩器
    const targetTokens = Math.floor(this.config.maxTokens * 0.85);
    const result = this.compressor.compress(messages, targetTokens, 'hybrid');

    // 更新上下文
    this.globalContext = result.messages.map((m: any) => ({
      sourceStep: 'compressed',
      type: 'output',
      content: m.content,
      timestamp: new Date(m.timestamp || Date.now()).getTime(),
      importance: m.importanceScore || 0
    }));
  }

  /**
   * 清空上下文
   */
  clear(): void {
    this.stepContexts.clear();
    this.globalContext = [];
  }

  /**
   * 获取统计信息
   */
  getStats(): {
    totalSteps: number;
    totalContextItems: number;
    estimatedTokens: number;
    compressionEnabled: boolean;
  } {
    const totalTokens = this.globalContext.reduce(
      (sum, item) => sum + TokenEstimator.estimate(JSON.stringify(item.content)),
      0
    );

    return {
      totalSteps: this.stepContexts.size,
      totalContextItems: this.globalContext.length,
      estimatedTokens: totalTokens,
      compressionEnabled: this.config.enableCompression
    };
  }

  /**
   * 获取特定步骤的上下文
   */
  getStepContext(stepId: string): StepContext | undefined {
    return this.stepContexts.get(stepId);
  }

  /**
   * 获取所有步骤的上下文
   */
  getAllContexts(): Map<string, StepContext> {
    return new Map(this.stepContexts);
  }
}

// ============================
// 便捷函数
// ============================

/**
 * 创建上下文管理器
 */
export function createContextManager(
  config?: Partial<ContextManagerConfig>
): ContextManager {
  return new ContextManager(config);
}

// ============================
// 导出
// ============================

export default ContextManager;