/**
 * Task Scheduler v3 - 高性能任务调度器
 * 
 * 核心特性：
 * 1. 基于优先级的任务队列
 * 2. 动态并发控制（基于系统负载）
 * 3. 任务超时和重试机制
 * 4. 饥饿检测和优先级提升
 * 5. 优雅关闭（drain模式）
 * 6. 完整的指标收集
 */

import { TaskNode, TaskResult, TaskStatus } from './task-graph.js';
import { EventEmitter } from 'events';

// ============================
// 类型定义
// ============================

/** 调度器配置 */
export interface TaskSchedulerConfig {
  /** 最大并发数 */
  maxConcurrency: number;
  /** 队列容量 */
  queueCapacity: number;
  /** 任务超时（毫秒） */
  taskTimeoutMs: number;
  /** 最大重试次数 */
  maxRetries: number;
  /** 重试延迟（毫秒） */
  retryDelayMs: number;
  /** 最大系统负载（CPU平均负载/核心数） */
  maxLoadAvg: number;
  /** 优雅关闭超时（毫秒） */
  drainTimeoutMs: number;
  /** 饥饿检测阈值（毫秒） */
  starvationThresholdMs: number;
}

/** 调度器状态 */
export type SchedulerState = 'idle' | 'running' | 'paused' | 'draining' | 'stopped';

/** 任务优先级 */
export type TaskPriority = 'critical' | 'high' | 'normal' | 'low';

/** 调度任务 */
export interface ScheduledTask {
  /** 任务ID */
  id: string;
  /** 任务节点 */
  node: TaskNode;
  /** 优先级 */
  priority: TaskPriority;
  /** 创建时间 */
  createdAt: number;
  /** 依赖的任务ID列表 */
  dependencies: string[];
  /** 已完成的依赖 */
  completedDeps: Set<string>;
  /** 重试次数 */
  retryCount: number;
  /** 任务状态 */
  status: TaskStatus;
  /** 执行开始时间 */
  startTime?: number;
  /** 执行结束时间 */
  endTime?: number;
  /** 执行结果 */
  result?: any;
  /** 错误信息 */
  error?: Error;
}

/** 执行上下文 */
export interface ExecutionContext {
  /** 取消信号 */
  signal?: AbortSignal;
  /** 依赖结果映射 */
  dependencyResults: Map<string, any>;
  /** 全局上下文数据 */
  globals: Map<string, any>;
}

/** 任务执行器接口 */
export interface TaskExecutor {
  /** 执行单个任务 */
  execute(task: TaskNode, context: ExecutionContext): Promise<any>;
  /** 批量执行任务 */
  executeBatch?(tasks: TaskNode[], context: ExecutionContext): Promise<any[]>;
}

/** 调度器指标 */
export interface SchedulerMetrics {
  /** 总任务数 */
  totalTasks: number;
  /** 待处理任务数 */
  pendingTasks: number;
  /** 运行中任务数 */
  runningTasks: number;
  /** 已完成任务数 */
  completedTasks: number;
  /** 失败任务数 */
  failedTasks: number;
  /** 重试次数 */
  retryCount: number;
  /** 平均执行时间 */
  avgExecutionTime: number;
  /** 队列等待时间 */
  avgQueueWaitTime: number;
  /** 系统负载 */
  systemLoad: number;
  /** 当前并发数 */
  currentConcurrency: number;
  /** 最大并发数 */
  maxConcurrency: number;
}

/** 调度结果 */
export interface ScheduleResult {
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
  /** 指标数据 */
  metrics: SchedulerMetrics;
}

// ============================
// 默认配置
// ============================

export const DEFAULT_SCHEDULER_CONFIG: TaskSchedulerConfig = {
  maxConcurrency: 10,
  queueCapacity: 200,
  taskTimeoutMs: 300000,
  maxRetries: 2,
  retryDelayMs: 800,
  maxLoadAvg: 0.85,
  drainTimeoutMs: 30000,
  starvationThresholdMs: 60000
};

// ============================
// TaskSchedulerV3 类
// ============================

export class TaskSchedulerV3 extends EventEmitter {
  private config: TaskSchedulerConfig;
  private state: SchedulerState = 'idle';
  private taskQueue: ScheduledTask[] = [];
  private runningTasks: Map<string, ScheduledTask> = new Map();
  private completedTasks: Map<string, ScheduledTask> = new Map();
  private taskMap: Map<string, ScheduledTask> = new Map();
  private executor?: TaskExecutor;
  private abortController?: AbortController;
  private metrics: SchedulerMetrics;
  private startTime: number = 0;
  private executionTimes: number[] = [];
  private queueWaitTimes: number[] = [];
  private drainTimeoutId?: NodeJS.Timeout;

  constructor(config: Partial<TaskSchedulerConfig> = {}) {
    super();
    this.config = { ...DEFAULT_SCHEDULER_CONFIG, ...config };
    this.metrics = this.createInitialMetrics();
  }

  // ============================
  // 公共 API
  // ============================

  /**
   * 设置任务执行器
   */
  setExecutor(executor: TaskExecutor): void {
    this.executor = executor;
  }

  /**
   * 提交任务
   */
  submit(node: TaskNode, priority: TaskPriority = 'normal'): boolean {
    if (this.state === 'stopped' || this.state === 'draining') {
      this.emit('error', new Error(`Cannot submit task in ${this.state} state`));
      return false;
    }

    if (this.taskQueue.length >= this.config.queueCapacity) {
      this.emit('queueFull', node.id);
      return false;
    }

    const task: ScheduledTask = {
      id: node.id,
      node,
      priority,
      createdAt: Date.now(),
      dependencies: [...node.dependencies],
      completedDeps: new Set(),
      retryCount: 0,
      status: 'pending'
    };

    this.taskMap.set(task.id, task);
    this.insertByPriority(task);
    this.metrics.totalTasks++;
    this.metrics.pendingTasks++;

    this.emit('taskSubmitted', task.id);
    
    if (this.state === 'running') {
      this.processQueue();
    }

    return true;
  }

  /**
   * 批量提交任务
   */
  submitBatch(nodes: TaskNode[], priority: TaskPriority = 'normal'): string[] {
    const submittedIds: string[] = [];
    
    for (const node of nodes) {
      if (this.submit(node, priority)) {
        submittedIds.push(node.id);
      }
    }

    return submittedIds;
  }

  /**
   * 启动调度器
   */
  async start(): Promise<void> {
    if (this.state === 'running') {
      return;
    }

    this.state = 'running';
    this.startTime = Date.now();
    this.abortController = new AbortController();
    
    this.emit('started');
    this.processQueue();
  }

  /**
   * 暂停调度器
   */
  pause(): void {
    if (this.state === 'running') {
      this.state = 'paused';
      this.emit('paused');
    }
  }

  /**
   * 恢复调度器
   */
  resume(): void {
    if (this.state === 'paused') {
      this.state = 'running';
      this.emit('resumed');
      this.processQueue();
    }
  }

  /**
   * 优雅关闭（等待所有任务完成）
   */
  async stop(graceful: boolean = true): Promise<void> {
    if (this.state === 'stopped') {
      return;
    }

    if (graceful && (this.runningTasks.size > 0 || this.taskQueue.length > 0)) {
      this.state = 'draining';
      this.emit('draining');

      // 设置超时
      const drainPromise = new Promise<void>((resolve) => {
        this.drainTimeoutId = setTimeout(() => {
          this.emit('drainTimeout');
          resolve();
        }, this.config.drainTimeoutMs);

        this.once('allTasksCompleted', () => {
          if (this.drainTimeoutId) {
            clearTimeout(this.drainTimeoutId);
            this.drainTimeoutId = undefined;
          }
          resolve();
        });
      });

      await drainPromise;
    }

    this.state = 'stopped';
    this.abortController?.abort();
    this.emit('stopped');
  }

  /**
   * 立即强制停止
   */
  forceStop(): void {
    if (this.drainTimeoutId) {
      clearTimeout(this.drainTimeoutId);
      this.drainTimeoutId = undefined;
    }

    this.state = 'stopped';
    this.abortController?.abort();
    
    // 取消所有运行中的任务
    for (const [taskId, task] of this.runningTasks) {
      task.status = 'cancelled';
      task.endTime = Date.now();
      this.completedTasks.set(taskId, task);
    }
    
    this.runningTasks.clear();
    this.emit('forceStopped');
  }

  /**
   * 等待所有任务完成
   */
  async waitForCompletion(): Promise<ScheduleResult> {
    return new Promise((resolve) => {
      if (this.isIdle()) {
        resolve(this.createScheduleResult());
        return;
      }

      this.once('allTasksCompleted', () => {
        resolve(this.createScheduleResult());
      });
    });
  }

  /**
   * 获取任务状态
   */
  getTaskStatus(taskId: string): TaskStatus | undefined {
    const task = this.taskMap.get(taskId);
    return task?.status;
  }

  /**
   * 获取任务结果
   */
  getTaskResult(taskId: string): any {
    const task = this.completedTasks.get(taskId);
    return task?.result;
  }

  /**
   * 获取当前指标
   */
  getMetrics(): SchedulerMetrics {
    this.updateSystemLoad();
    return { ...this.metrics };
  }

  /**
   * 获取调度器状态
   */
  getState(): SchedulerState {
    return this.state;
  }

  /**
   * 是否空闲
   */
  isIdle(): boolean {
    return this.runningTasks.size === 0 && this.taskQueue.length === 0;
  }

  /**
   * 获取队列深度
   */
  getQueueDepth(): number {
    return this.taskQueue.length;
  }

  /**
   * 获取运行中任务数
   */
  getRunningCount(): number {
    return this.runningTasks.size;
  }

  // ============================
  // 核心调度逻辑
  // ============================

  /**
   * 处理任务队列
   */
  private async processQueue(): Promise<void> {
    if (this.state !== 'running') {
      return;
    }

    // 检查系统负载
    if (this.shouldThrottle()) {
      this.emit('throttled', this.getCurrentLoad());
      setTimeout(() => this.processQueue(), 100);
      return;
    }

    // 检查并发限制
    while (
      this.runningTasks.size < this.config.maxConcurrency &&
      this.taskQueue.length > 0
    ) {
      const task = this.findNextRunnableTask();
      
      if (!task) {
        break;
      }

      // 从队列中移除
      const index = this.taskQueue.findIndex(t => t.id === task.id);
      if (index > -1) {
        this.taskQueue.splice(index, 1);
      }

      // 执行
      this.executeTask(task);
    }

    // 检查是否所有任务完成
    if (this.isIdle() && this.state === 'draining') {
      this.emit('allTasksCompleted');
    }

    // 定期检查饥饿任务
    this.checkStarvation();
  }

  /**
   * 查找下一个可执行的任务
   */
  private findNextRunnableTask(): ScheduledTask | undefined {
    // 按优先级排序查找
    const sortedQueue = [...this.taskQueue].sort((a, b) => 
      this.priorityValue(b.priority) - this.priorityValue(a.priority)
    );

    for (const task of sortedQueue) {
      // 检查依赖是否满足
      if (this.areDependenciesMet(task)) {
        return task;
      }
    }

    return undefined;
  }

  /**
   * 检查任务依赖是否满足
   */
  private areDependenciesMet(task: ScheduledTask): boolean {
    for (const depId of task.dependencies) {
      const depTask = this.completedTasks.get(depId);
      if (!depTask || depTask.status !== 'completed') {
        return false;
      }
    }
    return true;
  }

  /**
   * 执行任务
   */
  private async executeTask(task: ScheduledTask): Promise<void> {
    if (!this.executor) {
      throw new Error('No task executor set');
    }

    task.status = 'running';
    task.startTime = Date.now();
    this.runningTasks.set(task.id, task);
    this.metrics.pendingTasks--;
    this.metrics.runningTasks++;

    // 计算队列等待时间
    const queueWaitTime = task.startTime - task.createdAt;
    this.queueWaitTimes.push(queueWaitTime);
    this.updateAverageQueueWaitTime();

    this.emit('taskStarted', task.id);

    try {
      // 准备执行上下文
      const context: ExecutionContext = {
        signal: this.abortController?.signal,
        dependencyResults: this.getDependencyResults(task),
        globals: new Map()
      };

      // 执行（带超时）
      const result = await this.executeWithTimeout(
        () => this.executor!.execute(task.node, context),
        this.config.taskTimeoutMs
      );

      // 执行成功
      task.status = 'completed';
      task.result = result;
      task.endTime = Date.now();
      
      const executionTime = task.endTime - task.startTime;
      this.executionTimes.push(executionTime);
      this.updateAverageExecutionTime();

      this.metrics.runningTasks--;
      this.metrics.completedTasks++;

      this.emit('taskCompleted', task.id, result);

    } catch (error) {
      await this.handleTaskError(task, error);
    } finally {
      this.runningTasks.delete(task.id);
      this.completedTasks.set(task.id, task);
      
      // 通知依赖此任务的其他任务
      this.notifyDependents(task.id);
      
      // 继续处理队列
      this.processQueue();
    }
  }

  /**
   * 处理任务错误
   */
  private async handleTaskError(task: ScheduledTask, error: any): Promise<void> {
    const errorObj = error instanceof Error ? error : new Error(String(error));
    
    // 检查是否需要重试
    if (task.retryCount < this.config.maxRetries && this.shouldRetry(errorObj)) {
      task.retryCount++;
      task.status = 'pending';
      task.error = errorObj;
      
      this.metrics.retryCount++;
      this.emit('taskRetry', task.id, task.retryCount);

      // 延迟后重新入队
      await this.delay(this.config.retryDelayMs * task.retryCount);
      
      if (this.state === 'running' || this.state === 'paused') {
        this.insertByPriority(task);
        this.metrics.pendingTasks++;
      }
    } else {
      // 最终失败
      task.status = 'failed';
      task.error = errorObj;
      task.endTime = Date.now();
      
      this.metrics.runningTasks--;
      this.metrics.failedTasks++;

      this.emit('taskFailed', task.id, errorObj);
    }
  }

  /**
   * 判断是否应重试
   */
  private shouldRetry(error: Error): boolean {
    // 不重试特定错误
    const nonRetryableErrors = [
      'AbortError',
      'CancelError',
      'ValidationError',
      'NotFoundError'
    ];
    
    return !nonRetryableErrors.some(e => 
      error.name === e || error.message.includes(e)
    );
  }

  /**
   * 通知依赖任务
   */
  private notifyDependents(taskId: string): void {
    for (const task of this.taskQueue) {
      if (task.dependencies.includes(taskId)) {
        const depTask = this.completedTasks.get(taskId);
        if (depTask?.status === 'completed') {
          task.completedDeps.add(taskId);
        }
      }
    }
  }

  /**
   * 获取依赖结果
   */
  private getDependencyResults(task: ScheduledTask): Map<string, any> {
    const results = new Map<string, any>();
    
    for (const depId of task.dependencies) {
      const depTask = this.completedTasks.get(depId);
      if (depTask?.status === 'completed') {
        results.set(depId, depTask.result);
      }
    }
    
    return results;
  }

  // ============================
  // 优先级和队列管理
  // ============================

  /**
   * 按优先级插入任务
   */
  private insertByPriority(task: ScheduledTask): void {
    const priorityValue = this.priorityValue(task.priority);
    
    let insertIndex = this.taskQueue.length;
    for (let i = 0; i < this.taskQueue.length; i++) {
      if (this.priorityValue(this.taskQueue[i].priority) < priorityValue) {
        insertIndex = i;
        break;
      }
    }
    
    this.taskQueue.splice(insertIndex, 0, task);
  }

  /**
   * 优先级数值
   */
  private priorityValue(priority: TaskPriority): number {
    const values: Record<TaskPriority, number> = {
      critical: 100,
      high: 50,
      normal: 10,
      low: 1
    };
    return values[priority];
  }

  /**
   * 检查任务饥饿
   */
  private checkStarvation(): void {
    const now = Date.now();
    
    for (const task of this.taskQueue) {
      const waitTime = now - task.createdAt;
      
      if (waitTime > this.config.starvationThresholdMs) {
        // 提升优先级
        const oldPriority = task.priority;
        
        if (task.priority === 'low') {
          task.priority = 'normal';
        } else if (task.priority === 'normal') {
          task.priority = 'high';
        }
        
        if (task.priority !== oldPriority) {
          this.emit('priorityBoosted', task.id, oldPriority, task.priority);
        }
      }
    }
  }

  // ============================
  // 负载和限流
  // ============================

  /**
   * 是否应该限流
   */
  private shouldThrottle(): boolean {
    const load = this.getCurrentLoad();
    this.metrics.systemLoad = load;
    return load > this.config.maxLoadAvg;
  }

  /**
   * 获取当前系统负载
   */
  private getCurrentLoad(): number {
    try {
      const os = require('os');
      const loadAvg = os.loadavg()[0];
      const cpus = os.cpus().length || 1;
      return loadAvg / cpus;
    } catch {
      return 0;
    }
  }

  /**
   * 更新系统负载
   */
  private updateSystemLoad(): void {
    this.metrics.systemLoad = this.getCurrentLoad();
    this.metrics.currentConcurrency = this.runningTasks.size;
    this.metrics.maxConcurrency = this.config.maxConcurrency;
  }

  // ============================
  // 指标计算
  // ============================

  private createInitialMetrics(): SchedulerMetrics {
    return {
      totalTasks: 0,
      pendingTasks: 0,
      runningTasks: 0,
      completedTasks: 0,
      failedTasks: 0,
      retryCount: 0,
      avgExecutionTime: 0,
      avgQueueWaitTime: 0,
      systemLoad: 0,
      currentConcurrency: 0,
      maxConcurrency: this.config.maxConcurrency
    };
  }

  private updateAverageExecutionTime(): void {
    if (this.executionTimes.length === 0) return;
    
    const sum = this.executionTimes.reduce((a, b) => a + b, 0);
    this.metrics.avgExecutionTime = sum / this.executionTimes.length;
    
    // 限制数组大小
    if (this.executionTimes.length > 1000) {
      this.executionTimes = this.executionTimes.slice(-500);
    }
  }

  private updateAverageQueueWaitTime(): void {
    if (this.queueWaitTimes.length === 0) return;
    
    const sum = this.queueWaitTimes.reduce((a, b) => a + b, 0);
    this.metrics.avgQueueWaitTime = sum / this.queueWaitTimes.length;
    
    // 限制数组大小
    if (this.queueWaitTimes.length > 1000) {
      this.queueWaitTimes = this.queueWaitTimes.slice(-500);
    }
  }

  // ============================
  // 结果生成
  // ============================

  private createScheduleResult(): ScheduleResult {
    const results = new Map<string, TaskResult>();
    
    for (const [taskId, task] of this.completedTasks) {
      results.set(taskId, {
        nodeId: taskId,
        status: task.status,
        output: task.result,
        error: task.error,
        startTime: task.startTime,
        endTime: task.endTime,
        retryCount: task.retryCount
      });
    }

    return {
      results,
      successCount: this.metrics.completedTasks,
      failureCount: this.metrics.failedTasks,
      skippedCount: 0,
      totalTime: Date.now() - this.startTime,
      hasErrors: this.metrics.failedTasks > 0,
      metrics: this.getMetrics()
    };
  }

  // ============================
  // 工具函数
  // ============================

  private async executeWithTimeout<T>(
    fn: () => Promise<T>,
    timeout: number
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Task timeout after ${timeout}ms`));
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

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// ============================
// 便捷函数
// ============================

/**
 * 创建任务调度器
 */
export function createTaskScheduler(config?: Partial<TaskSchedulerConfig>): TaskSchedulerV3 {
  return new TaskSchedulerV3(config);
}

/**
 * 带执行器的调度器选项
 */
export interface SchedulerWithExecutorOptions {
  nodes: TaskNode[];
  executor: TaskExecutor;
  config?: Partial<TaskSchedulerConfig>;
  priority?: TaskPriority;
}

/**
 * 创建调度器并执行任务
 */
export async function scheduleAndExecute(
  options: SchedulerWithExecutorOptions
): Promise<ScheduleResult> {
  const scheduler = new TaskSchedulerV3(options.config);
  scheduler.setExecutor(options.executor);

  await scheduler.start();
  scheduler.submitBatch(options.nodes, options.priority || 'normal');

  const result = await scheduler.waitForCompletion();
  await scheduler.stop();

  return result;
}

// ============================
// 导出
// ============================

export default TaskSchedulerV3;
