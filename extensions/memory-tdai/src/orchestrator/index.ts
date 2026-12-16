/**
 * Task Orchestrator - 主入口
 * 
 * 整合依赖图、执行器、分解器，提供统一的编排能力
 */

import { TaskGraphBuilder } from './task-graph.js';
import { TaskExecutor } from './task-executor.js';
import { TaskDecomposer, SimpleLLMCaller, createTaskDecomposer } from './task-decomposer.js';
import { ContextManager } from './context-manager.js';

// 导出所有子模块
export {
  TaskGraphBuilder,
  TaskExecutor,
  TaskDecomposer,
  SimpleLLMCaller,
  createTaskDecomposer,
  ContextManager
};

// 导出类型
export type {
  TaskNode,
  TaskStatus,
  TaskResult,
  TaskGraph,
  ExecuteOptions,
  ExecutionResult,
  ToolExecutor,
  TaskPlan,
  TaskStep,
  DecomposeOptions,
  DecomposeResult
} from './task-graph.js';

export type {
  TaskPlan,
  TaskStep,
  DecomposeOptions,
  DecomposeResult,
  LLMCaller
} from './task-decomposer.js';

// ============================
// 主类
// ============================

/**
 * 任务编排器主类
 */
export class TaskOrchestrator {
  private decomposer: TaskDecomposer | null = null;
  private toolExecutor: any;
  
  constructor(options: {
    llmApiKey?: string;
    llmBaseUrl?: string;
    llmModel?: string;
    toolExecutor?: any;
  } = {}) {
    // 初始化 LLM 调用器
    if (options.llmApiKey) {
      this.decomposer = new TaskDecomposer(
        new SimpleLLMCaller({
          apiKey: options.llmApiKey,
          baseUrl: options.llmBaseUrl || 'https://api.openai.com/v1',
          model: options.llmModel || 'gpt-3.5-turbo'
        })
      );
    }
    
    this.toolExecutor = options.toolExecutor;
  }
  
  /**
   * 编排任务
   */
  async orchestrate(
    userRequest: string,
    options: {
      maxSteps?: number;
      maxParallel?: number;
      timeout?: number;
      context?: string;
    } = {}
  ): Promise<{
    success: boolean;
    result?: any;
    error?: string;
    metadata?: {
      steps: number;
      duration: number;
    };
  }> {
    const startTime = Date.now();
    
    if (!this.decomposer) {
      return {
        success: false,
        error: 'LLM not configured'
      };
    }
    
    try {
      // 1. 分解任务
      const decomposeResult = await this.decomposer.decompose(userRequest, {
        maxSteps: options.maxSteps || 15,
        context: options.context
      });
      
      if (!decomposeResult.success || !decomposeResult.plan) {
        return {
          success: false,
          error: decomposeResult.error || 'Task decomposition failed'
        };
      }
      
      // 2. 构建依赖图
      const builder = new TaskGraphBuilder();
      for (const step of decomposeResult.plan.steps) {
        builder.addNode({
          id: step.id,
          name: step.name,
          tool: step.tool,
          params: step.params,
          dependencies: step.dependencies,
          timeout: options.timeout || 60000
        });
      }
      
      const graph = builder.build();
      
      // 3. 执行
      const executor = new TaskExecutor(graph, this.toolExecutor);
      const result = await executor.execute({
        maxParallel: options.maxParallel || 3,
        defaultTimeout: options.timeout || 60000,
        onProgress: (completed, total, currentNode) => {
          console.log(`[Orchestrator] Progress: ${completed}/${total} (${currentNode})`);
        }
      });
      
      // 4. 聚合结果
      const outputs: string[] = [];
      for (const [nodeId, taskResult] of result.results) {
        if (taskResult.status === 'completed' && taskResult.output) {
          outputs.push(`## ${nodeId}\n${JSON.stringify(taskResult.output, null, 2)}`);
        } else if (taskResult.status === 'failed') {
          outputs.push(`## ${nodeId}\n❌ Error: ${taskResult.error?.message || 'Unknown error'}`);
        }
      }
      
      return {
        success: !result.hasErrors,
        result: outputs.join('\n\n---\n\n'),
        metadata: {
          steps: decomposeResult.plan.steps.length,
          duration: Date.now() - startTime
        }
      };
      
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  
  /**
   * 设置 LLM 调用器
   */
  setLLMCaller(apiKey: string, baseUrl?: string, model?: string): void {
    this.decomposer = new TaskDecomposer(
      new SimpleLLMCaller({
        apiKey,
        baseUrl: baseUrl || 'https://api.openai.com/v1',
        model: model || 'gpt-3.5-turbo'
      })
    );
  }
  
  /**
   * 设置工具执行器
   */
  setToolExecutor(executor: any): void {
    this.toolExecutor = executor;
  }
}

// ============================
// 便捷函数
// ============================

/**
 * 创建任务编排器
 */
export function createOrchestrator(options?: ConstructorParameters<typeof TaskOrchestrator>[0]): TaskOrchestrator {
  return new TaskOrchestrator(options);
}

// ============================
// 导出
// ============================

export default TaskOrchestrator;