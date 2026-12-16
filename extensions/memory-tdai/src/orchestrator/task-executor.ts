/**
 * Task Executor - 任务执行器
 * 
 * 核心功能：
 * 1. 按拓扑排序顺序执行任务
 * 2. 支持并行执行
 * 3. 错误处理与重试
 * 4. 进度回调
 * 5. 取消信号支持
 * 6. 集成 TaskSchedulerV3（可选）
 */

import { TaskGraph, TaskNode, TaskResult, TaskStatus } from './task-graph.js';
import { ToolAdapter } from './tool-adapter.js';
import { TaskSchedulerV3, type TaskSchedulerConfig, type ExecutionContext, type TaskPriority } from './task-scheduler-v3.js';

// ============================
// 类型定义
// ============================

/** 执行选项 */
export interface ExecuteOptions {
  /** 进度回调 */
  onProgress?: (completed: number, total: number, currentNode?: string) => void;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 最大并行数 */
  maxParallel?: number;
  /** 默认超时（毫秒）*/
  defaultTimeout?: number;
  /** 是否启用重试 */
  enableRetry?: boolean;
  /** 最大重试次数 */
  maxRetries?: number;
  /** 重试间隔（毫秒） */
  retryDelay?: number;
  /** 是否使用 V3 调度器 */
  useSchedulerV3?: boolean;
  /** V3 调度器配置（当 useSchedulerV3 为 true 时使用）*/
  schedulerV3Config?: Partial<TaskSchedulerConfig>;
  /** 任务优先级（V3 调度器使用）*/
  taskPriority?: TaskPriority;
}

/** 执行结果 */
export interface ExecutionResult {
  /** 所有任务结果 */
  results: Map<string, TaskResult>;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failureCount: number;
  /** 跳过数 */
  skippedCount: number;
  /** 总耗时（毫秒） */
  totalTime: number;
  /** 是否有错误 */
  hasErrors: boolean;
  /** 错误信息 */
  errors: Array<{ nodeId: string; error: string }>;
}

/** 工具执行器接口 */
export interface ToolExecutor {
  /** 执行工具 */
  execute(tool: string, params: Record<string, any>): Promise<any>;
  /** 工具列表 */
  listTools(): Promise<string[]>;
  /** 检查工具是否存在 */
  hasTool(tool: string): Promise<boolean>;
}

// ============================
// TaskExecutor 类
// ============================

/**
 * TaskExecutor 实现 TaskSchedulerV3 的 TaskExecutor 接口
 */
export class TaskExecutor {
  private graph: TaskGraph;
  private toolExecutor?: ToolExecutor;
  private executionOrder: string[][] = [];
  private results: Map<string, TaskResult> = new Map();
  private status: Map<string, TaskStatus> = new Map();
  private startTime: number = 0;
  private abortController?: AbortController;

  constructor(graph: TaskGraph, toolExecutor?: ToolExecutor) {
    this.graph = graph;
    this.toolExecutor = toolExecutor;
  }

  /**
   * 执行任务图（兼容模式）
   */
  async execute(options: ExecuteOptions = {}): Promise<ExecutionResult> {
    // 如果启用 V3 调度器，使用新的执行路径
    if (options.useSchedulerV3) {
      return this.executeWithSchedulerV3(options);
    }
    
    // 否则使用原有的执行逻辑
    return this.executeLegacy(options);
  }

  /**
   * 使用 V3 调度器执行任务图
   */
  private async executeWithSchedulerV3(options: ExecuteOptions): Promise<ExecutionResult> {
    const {
      signal,
      schedulerV3Config,
      taskPriority = 'normal'
    } = options;

    // 初始化 V3 调度器
    const schedulerConfig: TaskSchedulerConfig = {
      maxConcurrency: options.maxParallel || 10,
      queueCapacity: 200,
      taskTimeoutMs: options.defaultTimeout || 90000,
      maxRetries: options.maxRetries || 2,
      retryDelayMs: options.retryDelay || 800,
      maxLoadAvg: 0.85,
      drainTimeoutMs: 30000,
      starvationThresholdMs: 60000,
      ...schedulerV3Config
    };

    const scheduler = new TaskSchedulerV3(schedulerConfig);
    
    // 创建任务执行器适配器
    const self = this;
    const executorAdapter: any = {
      execute: async (task: TaskNode, context: ExecutionContext): Promise<any> => {
        // 准备参数（注入依赖结果）
        const params = self.injectDependenciesFromContext(task, context);
        
        // 执行工具
        if (self.toolExecutor) {
          return await self.toolExecutor.execute(task.tool, params);
        } else {
          return await self.mockExecute(task.tool, params);
        }
      }
    };

    scheduler.setExecutor(executorAdapter);

    // 设置取消信号
    if (signal) {
      const controller = new AbortController();
      signal.addEventListener('abort', () => controller.abort());
    }

    // 启动调度器
    await scheduler.start();

    // 提交所有任务
    const nodes = Array.from(this.graph.nodes.values());
    scheduler.submitBatch(nodes, taskPriority);

    // 等待完成
    const scheduleResult = await scheduler.waitForCompletion();
    
    // 关闭调度器
    await scheduler.stop();

    // 转换为 ExecutionResult 格式
    return {
      results: scheduleResult.results,
      successCount: scheduleResult.successCount,
      failureCount: scheduleResult.failureCount,
      skippedCount: scheduleResult.skippedCount,
      totalTime: scheduleResult.totalTime,
      hasErrors: scheduleResult.hasErrors,
      errors: Array.from(scheduleResult.results.values())
        .filter(r => r.status === 'failed' && r.error)
        .map(r => ({ nodeId: r.nodeId, error: r.error!.message }))
    };
  }

  /**
   * 从执行上下文注入依赖
   */
  private injectDependenciesFromContext(node: TaskNode, context: ExecutionContext): Record<string, any> {
    const params = { ...node.params };
    
    // 从 context 获取依赖结果
    if (context.dependencyResults) {
      const depResults: Record<string, any> = {};
      for (const [depId, output] of context.dependencyResults) {
        depResults[depId] = output;
      }
      params._dependencies = depResults;
      params._dependencyResults = depResults;
    }
    
    return params;
  }

  /**
   * 使用 V3 调度器的兼容执行方法
   * 暴露给 V3 调度器调用
   */
  executeTask(task: TaskNode, context: ExecutionContext): Promise<any> {
    return this.executeTaskInternal(task, context);
  }

  private async executeTaskInternal(task: TaskNode, context: ExecutionContext): Promise<any> {
    // 准备参数
    const params = this.injectDependenciesFromContext(task, context);
    
    // 执行工具
    if (this.toolExecutor) {
      return await this.toolExecutor.execute(task.tool, params);
    } else {
      return await this.mockExecute(task.tool, params);
    }
  }

  /**
   * 原有执行逻辑（兼容模式）
   */
  private async executeLegacy(options: ExecuteOptions): Promise<ExecutionResult> {
    const {
      onProgress,
      signal,
      maxParallel = 5,
      defaultTimeout = 60000,
      enableRetry = true,
      maxRetries = 3,
      retryDelay = 1000
    } = options;

    // 初始化
    this.startTime = Date.now();
    this.results = new Map();
    this.status = new Map();

    // 设置取消信号
    if (signal) {
      this.abortController = new AbortController();
      signal.addEventListener('abort', () => {
        this.abortController?.abort();
      });
    }

    // 拓扑排序获取执行顺序
    try {
      const TaskGraphBuilder = (await import('./task-graph.js')).TaskGraphBuilder;
      const builder = new TaskGraphBuilder();
      for (const node of this.graph.nodes.values()) {
        builder.addNode(node);
      }
      this.executionOrder = builder.topologicalSort();
    } catch (error) {
      return this.createErrorResult(`Topological sort failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    // 初始化所有节点状态
    for (const nodeId of this.graph.nodes.keys()) {
      this.status.set(nodeId, 'pending');
      this.results.set(nodeId, {
        nodeId,
        status: 'pending'
      });
    }

    const totalNodes = this.graph.nodes.size;
    let completedNodes = 0;
    const errors: Array<{ nodeId: string; error: string }> = [];

    // 按批次执行
    for (let batchIndex = 0; batchIndex < this.executionOrder.length; batchIndex++) {
      // 检查是否取消
      if (this.abortController?.signal.aborted) {
        // 标记剩余节点为取消
        for (const nodeId of this.graph.nodes.keys()) {
          if (this.status.get(nodeId) === 'pending') {
            this.setStatus(nodeId, 'cancelled');
            this.results.set(nodeId, {
              nodeId,
              status: 'cancelled',
              error: new Error('Execution cancelled')
            });
          }
        }
        break;
      }

      const batch = this.executionOrder[batchIndex];
      
      // 并行执行当前批次
      const batchPromises = batch.map(async (nodeId) => {
        const node = this.graph.nodes.get(nodeId)!;
        
        // 设置状态为运行中
        this.setStatus(nodeId, 'running');
        
        // 执行前置条件检查
        if (node.precondition) {
          try {
            const preCheck = await node.precondition();
            if (!preCheck) {
              this.setStatus(nodeId, 'skipped');
              return;
            }
          } catch (error) {
            this.setStatus(nodeId, 'failed', error);
            errors.push({ nodeId, error: `Precondition failed: ${error instanceof Error ? error.message : String(error)}` });
            return;
          }
        }

        // 执行任务
        const result = await this.executeNode(node, defaultTimeout, enableRetry, maxRetries, retryDelay);
        
        if (result.error) {
          this.setStatus(nodeId, 'failed', result.error);
          errors.push({ nodeId, error: result.error.message });
        } else {
          this.setStatus(nodeId, 'completed', null, result.output);
        }

        // 更新进度
        completedNodes++;
        onProgress?.(completedNodes, totalNodes, nodeId);
      });

      // 等待当前批次完成
      await Promise.all(batchPromises);
    }

    // 统计结果
    let successCount = 0;
    let failureCount = 0;
    let skippedCount = 0;

    for (const result of this.results.values()) {
      switch (result.status) {
        case 'completed':
          successCount++;
          break;
        case 'failed':
          failureCount++;
          break;
        case 'skipped':
        case 'cancelled':
          skippedCount++;
          break;
      }
    }

    return {
      results: this.results,
      successCount,
      failureCount,
      skippedCount,
      totalTime: Date.now() - this.startTime,
      hasErrors: failureCount > 0,
      errors
    };
  }

  /**
   * 执行单个节点
   */
  private async executeNode(
    node: TaskNode,
    defaultTimeout: number,
    enableRetry: boolean,
    maxRetries: number,
    retryDelay: number
  ): Promise<TaskResult> {
    const timeout = node.timeout || defaultTimeout;
    let lastError: Error | undefined;
    const maxAttempts = (node.retries || 0) + 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        // 检查取消
        if (this.abortController?.signal.aborted) {
          throw new Error('Execution cancelled');
        }

        const startTime = Date.now();
        
        // 准备参数（注入依赖结果）
        const params = this.injectDependencies(node);
        
        // 执行工具
        let output: any;
        
        if (this.toolExecutor) {
          output = await this.executeWithTimeout(
            () => this.toolExecutor!.execute(node.tool, params),
            timeout
          );
        } else {
          // 没有工具执行器，模拟执行
          output = await this.executeWithTimeout(
            () => this.mockExecute(node.tool, params),
            timeout
          );
        }

        // 执行后验证
        if (node.postcondition) {
          const postCheck = await node.postcondition(output);
          if (!postCheck) {
            throw new Error('Postcondition failed');
          }
        }

        return {
          nodeId: node.id,
          status: 'completed',
          output,
          startTime,
          endTime: Date.now(),
          retryCount: attempt
        };

      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        
        // 如果是取消或已达到最大重试次数，停止重试
        if (lastError.message === 'Execution cancelled' || attempt >= maxAttempts - 1) {
          break;
        }

        // 等待后重试
        if (enableRetry && attempt < maxAttempts - 1) {
          await this.delay(retryDelay * (attempt + 1));
        }
      }
    }

    return {
      nodeId: node.id,
      status: 'failed',
      error: lastError,
      retryCount: maxAttempts - 1
    };
  }

  /**
   * 注入依赖结果到参数
   */
  private injectDependencies(node: TaskNode): Record<string, any> {
    const params = { ...node.params };
    
    // 获取当前节点的依赖
    const dependencies = this.graph.edges.get(node.id);
    if (!dependencies) return params;
    
    // 构建依赖结果映射
    const depResults: Record<string, any> = {};
    
    for (const depId of dependencies) {
      const depResult = this.results.get(depId);
      if (depResult && depResult.status === 'completed') {
        depResults[depId] = depResult.output;
      }
    }
    
    // 注入依赖结果
    params._dependencies = depResults;
    params._dependencyResults = depResults;
    
    // 也支持按依赖ID直接访问
    for (const [depId, output] of Object.entries(depResults)) {
      params[`_${depId}_output`] = output;
    }
    
    return params;
  }

  /**
   * 带超时执行
   */
  private async executeWithTimeout<T>(
    fn: () => Promise<T>,
    timeout: number
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Execution timeout after ${timeout}ms`));
      }, timeout);

      fn()
        .then(result => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch(error => {
          clearTimeout(timer);
          reject(error);
        });
    });
  }

  /**
   * 模拟执行（当没有真实工具执行器时）
   */
  private async mockExecute(tool: string, params: Record<string, any>): Promise<any> {
    // 模拟执行延迟
    await this.delay(100 + Math.random() * 200);
    
    // 返回模拟结果
    return {
      tool,
      params,
      timestamp: Date.now(),
      mock: true,
      output: `Executed ${tool} with params: ${JSON.stringify(params).slice(0, 100)}`
    };
  }

  /**
   * 延迟
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 设置节点状态
   */
  private setStatus(
    nodeId: string,
    status: TaskStatus,
    error?: Error | null,
    output?: any
  ): void {
    this.status.set(nodeId, status);
    
    const existing = this.results.get(nodeId) || { nodeId };
    
    this.results.set(nodeId, {
      ...existing,
      status,
      output,
      error: error instanceof Error ? error : (error ? new Error(String(error)) : undefined),
      startTime: existing.startTime || Date.now(),
      endTime: status === 'completed' || status === 'failed' || status === 'skipped' ? Date.now() : undefined
    });
  }

  /**
   * 创建错误结果
   */
  private createErrorResult(errorMessage: string): ExecutionResult {
    return {
      results: this.results,
      successCount: 0,
      failureCount: this.graph.nodes.size,
      skippedCount: 0,
      totalTime: Date.now() - this.startTime,
      hasErrors: true,
      errors: [{ nodeId: 'root', error: errorMessage }]
    };
  }

  /**
   * 获取执行进度
   */
  getProgress(): { completed: number; total: number; percentage: number } {
    let completed = 0;
    for (const status of this.status.values()) {
      if (status === 'completed' || status === 'failed' || status === 'skipped') {
        completed++;
      }
    }
    return {
      completed,
      total: this.graph.nodes.size,
      percentage: this.graph.nodes.size > 0 ? (completed / this.graph.nodes.size) * 100 : 0
    };
  }

  /**
   * 获取当前执行状态
   */
  getStatus(): Map<string, TaskStatus> {
    return new Map(this.status);
  }

  /**
   * 获取所有结果
   */
  getResults(): Map<string, TaskResult> {
    return new Map(this.results);
  }

  /**
   * 取消执行
   */
  cancel(): void {
    this.abortController?.abort();
  }
}

// ============================
// 便捷函数
// ============================

/**
 * 创建任务执行器
 */
export function createTaskExecutor(graph: TaskGraph, toolExecutor?: ToolExecutor): TaskExecutor {
  return new TaskExecutor(graph, toolExecutor);
}

/**
 * 快速执行任务计划
 */
export async function executeTaskPlan(
  steps: Array<{
    id: string;
    tool: string;
    params?: Record<string, any>;
    dependencies?: string[];
  }>,
  options: ExecuteOptions = {}
): Promise<ExecutionResult> {
  const { TaskGraphBuilder } = await import('./task-graph.js');
  
  const builder = new TaskGraphBuilder();
  for (const step of steps) {
    builder.addNode({
      id: step.id,
      tool: step.tool,
      params: step.params || {},
      dependencies: step.dependencies || [],
      retries: 0
    });
  }
  
  const graph = builder.build();
  const executor = new TaskExecutor(graph);
  
  return executor.execute(options);
}

// ============================
// 导出
// ============================

export default TaskExecutor;