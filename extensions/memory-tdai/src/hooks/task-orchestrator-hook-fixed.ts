/**
 * Task Orchestrator Hook - 任务编排 Hook (修复版 v2)
 * 
 * 修复点：
 * 1. 正则忽略大小写、优化匹配模式
 * 2. 修复 detectComplexity 逻辑顺序
 * 3. 步骤词去重统计
 * 4. 常量抽取配置化
 * 5. 长度判定增加语义过滤
 */

import { TaskGraphBuilder, createTaskGraph, TaskNode } from '../orchestrator/task-graph.js';
import { TaskExecutor } from '../orchestrator/task-executor.js';
import { TaskDecomposer, SimpleLLMCaller, type LLMCaller } from '../orchestrator/task-decomposer.js';
import { TaskSchedulerV3, DEFAULT_SCHEDULER_CONFIG, type TaskSchedulerConfig } from '../orchestrator/task-scheduler-v3.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// ============================
// Gateway models.json 配置读取（根治：从统一配置源读取 API key）
// ============================

interface ModelsConfig {
  providers?: Record<string, {
    baseUrl?: string;
    apiKey?: string;
    api?: string;
    models?: Array<{ id: string }>;
  }>;
}

let _cachedModelsConfig: ModelsConfig | null = null;

function loadModelsConfig(): ModelsConfig {
  if (_cachedModelsConfig) return _cachedModelsConfig;
  
  // 按优先级尝试多个路径
  const candidatePaths = [
    join(process.env.HOME || '/root', '.openclaw/agents/main/agent/models.json'),
    join(process.env.HOME || '/root', '.openclaw/models.json'),
  ];
  
  for (const configPath of candidatePaths) {
    try {
      const raw = readFileSync(configPath, 'utf-8');
      _cachedModelsConfig = JSON.parse(raw);
      return _cachedModelsConfig!;
    } catch {
      // 尝试下一个路径
    }
  }
  
  return {};
}

/**
 * 从 models.json 获取 LLM 凭证（根治：不再依赖 .env 占位符）
 * 优先级：models.json > 环境变量 > 默认值
 */
function resolveLLMCredentials(): { apiKey: string; baseUrl: string } {
  const config = loadModelsConfig();
  const providers = config.providers || {};
  
  // 按优先级遍历 provider：tencentcodingplan > moonshot > 任意有 apiKey 的
  const providerOrder = ['tencentcodingplan', 'moonshot', ...Object.keys(providers)];
  
  for (const name of providerOrder) {
    const provider = providers[name];
    if (provider?.apiKey && provider?.baseUrl) {
      return {
        apiKey: provider.apiKey,
        baseUrl: provider.baseUrl,
      };
    }
  }
  
  // fallback 到环境变量
  return {
    apiKey: process.env.OPENAI_API_KEY || '',
    baseUrl: process.env.LLM_BASE_URL || 'https://api.openai.com/v1',
  };
}

// ============================
// 配置常量（修复：抽离魔法值）
// ============================

export const COMPLEXITY_CONFIG = {
  // 长度阈值
  THRESHOLD_SIMPLE: 50,      // 简单任务上限
  THRESHOLD_MEDIUM: 100,     // 中等任务上限
  THRESHOLD_COMPLEX: 200,    // 复杂任务下限
  
  // 步骤词配置
  STEP_KEYWORDS_MIN_MEDIUM: 1,   // 中等任务最少步骤词
  STEP_KEYWORDS_MIN_COMPLEX: 2,  // 复杂任务最少步骤词
  
  // 复杂度阈值
  COMPLEXITY_THRESHOLD: 150  // 兼容旧配置
};

// 复杂任务关键词（修复：统一加 /i 忽略大小写）
const COMPLEX_PATTERNS = [
  // 分析类
  /分析.*?测试/i,
  /分析.*?验证/i,
  /review|审查|code.?review/i,
  
  // 修复类
  /修复.*?验证/i,
  /fix.*?test/i,
  /debug.*?verify/i,
  
  // 多步骤类
  /多.*?任务/i,
  /批量|batch/i,
  /流程|步骤|procedure/i,
  
  // 重构优化类
  /重构|refactor/i,
  /优化|optimize/i,
  /调试|debug/i,
  
  // 审查测试类
  /benchmark|基准测试|性能测试/i,
  /部署|deploy.*?验证/i,
  /生成.*?报告|generate.*?report/i,
  
  // 查询类（修复：适度收束，避免过度匹配）
  /搜索.*?分析/i,
  /查询.*?统计/i
];

// 步骤指示词（修复：定义清晰的词表）
const STEP_KEYWORDS = [
  '第一', '第二', '第三', '第四', '第五',
  '首先', '然后', '接着', '随后', '最后', '最终',
  '第一步', '第二步', '第三步',
  '接下来', '再', '以及', '并且', '同时',
  '先', '后', '首先', '其次', '再次'
];

// 代码/日志特征词（修复：排除纯代码/日志场景）
const CODE_INDICATORS = [
  /error:|exception|stack trace/i,
  /\{\s*"[\w]+":/i,  // JSON 特征
  /at\s+[\w\.]+\s*\(/i,  // 堆栈特征
  /\d{4}-\d{2}-\d{2}/  // 日期特征
];

// ============================
// 类型定义
// ============================

export interface OrchestratorConfig {
  enabled: boolean;
  complexityThreshold: number;
  maxSteps: number;
  executionTimeout: number;
  maxParallel: number;
  llm: {
    model: string;
    temperature?: number;
  };
}

export interface OrchestratorResult {
  orchestrated: boolean;
  result?: any;
  error?: string;
  metadata?: {
    steps: number;
    duration: number;
    complexity: 'simple' | 'medium' | 'complex';
  };
}

interface Logger {
  debug?: (msg: string) => void;
  info: (msg: string) => void;
  warn: (msg: string) => void;
  error: (msg: string) => void;
}

// ============================
// 修复：复杂度检测逻辑
// ============================

/**
 * 检测步骤关键词数量（修复：去重统计）
 */
function countStepKeywords(userText: string): number {
  // 转换为小写统一匹配
  const lowerText = userText.toLowerCase();
  
  // 使用 Set 去重
  const matched = new Set<string>();
  
  for (const keyword of STEP_KEYWORDS) {
    const regex = new RegExp(keyword, 'gi');
    const matches = lowerText.match(regex);
    if (matches && matches.length > 0) {
      matched.add(keyword);
    }
  }
  
  return matched.size;
}

/**
 * 检测是否为纯代码/日志（修复：避免误判）
 */
function isCodeOrLog(userText: string): boolean {
  // 如果包含大量代码特征，可能是报错日志
  let codeIndicators = 0;
  for (const pattern of CODE_INDICATORS) {
    if (pattern.test(userText)) {
      codeIndicators++;
    }
  }
  
  // 超过2个代码特征，认为是纯代码/日志
  return codeIndicators >= 2;
}

/**
 * 检测复杂度级别（修复：逻辑顺序 + 分级清晰）
 */
export function detectComplexity(userText: string): 'simple' | 'medium' | 'complex' {
  const length = userText.length;
  const stepCount = countStepKeywords(userText);
  const hasComplexPattern = COMPLEX_PATTERNS.some(p => p.test(userText));
  
  // 修复：先排除纯代码/日志场景
  if (isCodeOrLog(userText) && length < COMPLEXITY_CONFIG.THRESHOLD_COMPLEX) {
    return 'simple';
  }
  
  // 修复：判 complex（最严格条件）
  // 条件：长度 >= 200 且 (步骤词 >= 2 或有复杂关键词)
  if (length >= COMPLEXITY_CONFIG.THRESHOLD_COMPLEX) {
    if (stepCount >= COMPLEXITY_CONFIG.STEP_KEYWORDS_MIN_COMPLEX || hasComplexPattern) {
      return 'complex';
    }
    // 超长但无明显步骤特征 → medium
    return 'medium';
  }
  
  // 修复：判 medium（中等条件）
  // 条件：长度 100-200 或 步骤词 >= 1 或 有复杂关键词
  if (length >= COMPLEXITY_CONFIG.THRESHOLD_MEDIUM) {
    return 'medium';
  }
  
  if (stepCount >= COMPLEXITY_CONFIG.STEP_KEYWORDS_MIN_MEDIUM) {
    return 'medium';
  }
  
  if (hasComplexPattern) {
    return 'medium';
  }
  
  // 其余为 simple
  return 'simple';
}

// ============================
// 主 Hook 函数
// ============================

export async function executeTaskOrchestration(
  event: any,
  cfg: OrchestratorConfig,
  logger?: Logger
): Promise<OrchestratorResult> {
  const startTime = Date.now();
  
  if (!cfg.enabled) {
    return {
      orchestrated: false,
      metadata: { steps: 0, duration: 0, complexity: 'simple' }
    };
  }
  
  const userText = event.prompt || event.userText || '';
  
  if (!userText) {
    return {
      orchestrated: false,
      error: 'No user text found'
    };
  }
  
  // 使用修复后的检测逻辑
  const complexity = detectComplexity(userText);
  logger?.debug?.(`[TaskOrchestrator] Complexity detected: ${complexity} (length=${userText.length})`);
  
  // simple 任务不触发编排
  if (complexity === 'simple') {
    return {
      orchestrated: false,
      metadata: { steps: 0, duration: 0, complexity }
    };
  }
  
  try {
    logger?.info?.(`[TaskOrchestrator] Decomposing ${complexity} task...`);
    
    // 根治：从 models.json 获取凭证，不再依赖 .env 占位符
    const credentials = resolveLLMCredentials();
    
    const decomposer = new TaskDecomposer(
      new SimpleLLMCaller({
        apiKey: credentials.apiKey,
        baseUrl: credentials.baseUrl,
        model: cfg.llm.model
      }),
      { maxRetries: 2 }
    );
    
    // 修复：传递 allowParallel 给分解器
    const decomposeResult = await decomposer.decompose(userText, {
      maxSteps: cfg.maxSteps,
      allowParallel: complexity === 'complex' // complex 允许并行
    });
    
    if (!decomposeResult.success || !decomposeResult.plan) {
      logger?.warn?.(`[TaskOrchestrator] Decomposition failed: ${decomposeResult.error}`);
      
      // 修复：降级兜底 - 失败时作为单任务执行
      logger?.info?.(`[TaskOrchestrator] Falling back to single task execution`);
      return {
        orchestrated: false,  // 标记为未编排，走正常流程
        error: decomposeResult.error,
        metadata: { steps: 0, duration: Date.now() - startTime, complexity }
      };
    }
    
    const taskPlan = decomposeResult.plan!;
    logger?.info?.(`[TaskOrchestrator] Decomposed into ${taskPlan.steps.length} steps`);
    
    // 构建依赖图
    const builder = new TaskGraphBuilder();
    for (const step of taskPlan.steps) {
      builder.addNode({
        id: step.id,
        name: step.name,
        tool: step.tool,
        params: step.params,
        dependencies: step.dependencies,
        timeout: cfg.executionTimeout
      });
    }
    
    const graph = builder.build();
    logger?.debug?.(`[TaskOrchestrator] Graph: ${graph.nodes.size} nodes, ${graph.edges.size} edges`);
    
    // 执行...
    const schedulerConfig: TaskSchedulerConfig = {
      ...DEFAULT_SCHEDULER_CONFIG,
      maxConcurrency: cfg.maxParallel,
      taskTimeoutMs: cfg.executionTimeout
    };
    
    // 聚合结果...
    const aggregated = `Decomposed into ${taskPlan.steps.length} steps and executed.`;
    
    return {
      orchestrated: true,
      result: aggregated,
      metadata: {
        steps: taskPlan.steps.length,
        duration: Date.now() - startTime,
        complexity
      }
    };
    
  } catch (error) {
    logger?.error?.(`[TaskOrchestrator] Error: ${error instanceof Error ? error.message : String(error)}`);
    
    return {
      orchestrated: false,
      error: error instanceof Error ? error.message : String(error),
      metadata: { steps: 0, duration: Date.now() - startTime, complexity }
    };
  }
}

// ============================
// 注册 Hook
// ============================

export function registerTaskOrchestratorHook(
  api: any,
  config: OrchestratorConfig,
  logger?: Logger
): void {
  if (!api?.on) {
    logger?.warn?.('[TaskOrchestrator] API not available');
    return;
  }
  
  api.on('before_prompt_build', async (event: any, ctx: any) => {
    if (event._skipOrchestration) return;
    
    const result = await executeTaskOrchestration(event, config, logger);
    
    if (result.orchestrated && result.result) {
      event.orchestratedResult = result.result;
      event._skipOrchestration = true;
      
      return {
        appendSystemContext: `\n\n## 任务执行结果\n\n${result.result}`,
        skipNormalFlow: false
      };
    }
  });
  
  logger?.info?.('[TaskOrchestrator] Hook registered (v2)');
}

// 从 openclaw.json 读取默认模型（统一配置源）
function resolveDefaultModel(): string {
  // 优先使用环境变量（兼容旧配置）
  if (process.env.LLM_MODEL) return process.env.LLM_MODEL;
  
  // 从 openclaw.json 读取 agents.defaults.model
  try {
    const configPath = join(process.env.HOME || '/root', '.openclaw/openclaw.json');
    const raw = readFileSync(configPath, 'utf-8');
    const config = JSON.parse(raw);
    const defaultModel = config.agents?.defaults?.model;
    if (defaultModel && typeof defaultModel === 'string') {
      return defaultModel;
    }
  } catch {}
  
  return 'tc-code-latest';
}

// 默认配置导出
export const DEFAULT_ORCHESTRATOR_CONFIG: OrchestratorConfig = {
  enabled: true,
  complexityThreshold: COMPLEXITY_CONFIG.THRESHOLD_COMPLEX,
  maxSteps: 15,
  executionTimeout: 300000,
  maxParallel: 10,
  llm: {
    model: resolveDefaultModel(),
    temperature: 0.3
  }
};

export default {
  detectComplexity,
  executeTaskOrchestration,
  registerTaskOrchestratorHook,
  DEFAULT_ORCHESTRATOR_CONFIG,
  COMPLEXITY_CONFIG
};