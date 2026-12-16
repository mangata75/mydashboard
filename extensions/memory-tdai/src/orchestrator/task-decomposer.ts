/**
 * Task Decomposer - 任务分解器 (加固版 v2)
 * 
 * 修复点：
 * 1. Prompt 加固：强制纯 JSON 输出
 * 2. Schema 校验：字段必填/去重/循环检测
 * 3. 最大步数封顶
 * 4. allowParallel 传入 Prompt
 * 5. 异常降级兜底
 */

import { type LLMCaller } from './task-decomposer.js';

// ============================
// 类型定义
// ============================

export interface TaskPlan {
  description: string;
  steps: TaskStep[];
  estimatedTime?: number;
  metadata?: Record<string, any>;
}

export interface TaskStep {
  id: string;
  name: string;
  tool: string;
  params: Record<string, any>;
  dependencies: string[];
  description?: string;
  estimatedTime?: number;
}

export interface DecomposeOptions {
  maxSteps?: number;
  allowParallel?: boolean;
  context?: string;
  preferences?: Record<string, any>;
}

export interface DecomposeResult {
  success: boolean;
  plan?: TaskPlan;
  error?: string;
  retryCount: number;
  duration: number;
}

// 默认可用工具
const DEFAULT_TOOLS = [
  { name: 'read_file', description: '读取文件内容', params: { path: 'string', limit: 'number' } },
  { name: 'write_file', description: '写入文件内容', params: { path: 'string', content: 'string' } },
  { name: 'edit_file', description: '编辑文件内容', params: { path: 'string', oldString: 'string', newString: 'string' } },
  { name: 'list_directory', description: '列出目录内容', params: { path: 'string' } },
  { name: 'bash', description: '执行 bash 命令', params: { command: 'string', timeout: 'number' } },
  { name: 'git_status', description: '获取 git 状态', params: {} },
  { name: 'git_diff', description: '获取 git diff', params: { filePath: 'string' } },
  { name: 'search_files', description: '搜索文件内容', params: { pattern: 'string', path: 'string' } },
  { name: 'analyze_code', description: '分析代码', params: { filePath: 'string' } },
  { name: 'run_tests', description: '运行测试', params: { testPath: 'string', pattern: 'string' } },
  { name: 'web_search', description: '网络搜索', params: { query: 'string' } },
  { name: 'browser_open', description: '打开浏览器', params: { url: 'string' } }
];

const TOOL_WHITELIST = new Set(DEFAULT_TOOLS.map(t => t.name));

// ============================
// 校验函数
// ============================

/**
 * 校验 TaskPlan 结构
 */
function validateTaskPlan(plan: any, maxSteps: number): { valid: boolean; error?: string } {
  if (!plan || typeof plan !== 'object') {
    return { valid: false, error: 'Plan must be an object' };
  }
  
  if (!Array.isArray(plan.steps)) {
    return { valid: false, error: 'Plan must have steps array' };
  }
  
  // 步数封顶
  if (plan.steps.length > maxSteps) {
    return { valid: false, error: `Too many steps: ${plan.steps.length} > ${maxSteps}` };
  }
  
  if (plan.steps.length === 0) {
    return { valid: false, error: 'Steps array cannot be empty' };
  }
  
  // ID 去重
  const ids = plan.steps.map((s: any) => s.id);
  const uniqueIds = new Set(ids);
  if (uniqueIds.size !== ids.length) {
    return { valid: false, error: 'Duplicate step IDs found' };
  }
  
  // 循环依赖检测
  const deps = new Map<string, string[]>();
  for (const step of plan.steps) {
    deps.set(step.id, step.dependencies || []);
  }
  
  // DFS 检测循环
  const visited = new Set<string>();
  const recursionStack = new Set<string>();
  
  function hasCycle(nodeId: string): boolean {
    visited.add(nodeId);
    recursionStack.add(nodeId);
    
    const nodeDeps = deps.get(nodeId) || [];
    for (const dep of nodeDeps) {
      if (!visited.has(dep)) {
        if (hasCycle(dep)) return true;
      } else if (recursionStack.has(dep)) {
        return true;
      }
    }
    
    recursionStack.delete(nodeId);
    return false;
  }
  
  for (const id of deps.keys()) {
    if (!visited.has(id) && hasCycle(id)) {
      return { valid: false, error: `Circular dependency detected involving: ${id}` };
    }
  }
  
  // 字段必填校验
  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    if (!step.id || typeof step.id !== 'string') {
      return { valid: false, error: `Step ${i}: missing or invalid id` };
    }
    if (!step.tool || typeof step.tool !== 'string') {
      return { valid: false, error: `Step ${i}: missing or invalid tool` };
    }
    if (!TOOL_WHITELIST.has(step.tool)) {
      return { valid: false, error: `Step ${i}: unknown tool "${step.tool}"` };
    }
    if (!Array.isArray(step.dependencies)) {
      return { valid: false, error: `Step ${i}: dependencies must be array` };
    }
    // dependencies 为空必须是 []
    if (step.dependencies === null || step.dependencies === undefined) {
      return { valid: false, error: `Step ${i}: dependencies must be [] not null` };
    }
  }
  
  return { valid: true };
}

// ============================
// TaskDecomposer 类
// ============================

export class TaskDecomposer {
  private llmCaller: LLMCaller;
  private tools = DEFAULT_TOOLS;
  private maxRetries = 3;
  private retryDelay = 1000;

  constructor(llmCaller: LLMCaller, options: { tools?: typeof DEFAULT_TOOLS; maxRetries?: number; retryDelay?: number } = {}) {
    this.llmCaller = llmCaller;
    if (options.tools) this.tools = options.tools;
    if (options.maxRetries) this.maxRetries = options.maxRetries;
    if (options.retryDelay) this.retryDelay = options.retryDelay;
  }

  async decompose(userRequest: string, options: DecomposeOptions = {}): Promise<DecomposeResult> {
    const startTime = Date.now();
    const { maxSteps = 15, allowParallel = true } = options;

    let lastError: string | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        // 构建加固 Prompt
        const prompt = this.build加固Prompt(userRequest, maxSteps, allowParallel);
        
        const response = await this.llmCaller.call(prompt, {
          temperature: 0.3,
          max_tokens: 3000
        });

        // 解析 + 校验
        const plan = this.parseAndValidate(response, maxSteps);
        
        return {
          success: true,
          plan,
          retryCount: attempt,
          duration: Date.now() - startTime
        };

      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        
        if (attempt < this.maxRetries) {
          // 指数退避
          await this.delay(this.retryDelay * Math.pow(2, attempt));
        }
      }
    }

    return {
      success: false,
      error: lastError,
      retryCount: this.maxRetries,
      duration: Date.now() - startTime
    };
  }

  /**
   * 修复：加固版 Prompt - 强制纯 JSON 输出
   */
  private build加固Prompt(userRequest: string, maxSteps: number, allowParallel: boolean): string {
    const toolsList = this.tools.map(t => 
      `- **${t.name}**: ${t.description}`
    ).join('\n');

    return `你是一个任务规划专家。请将用户的复杂请求分解为可执行的子任务。

## 重要约束（必须严格遵守）

1. **只返回纯 JSON**：禁止任何 markdown、注释、前置后语解释文字
2. **字段严格必填**：id、name、tool、params、description、dependencies（空时为[]）
3. **步数上限**：最多 ${maxSteps} 个步骤
4. **依赖格式**：dependencies 是字符串数组，如 ["step1", "step2"]，空数组写作 []

## 可用工具
${toolsList}

## 并行策略
${allowParallel 
  ? '无依赖的步骤可以并行执行，请合理设置 dependencies 以最大化并行度' 
  : '所有步骤按顺序执行，dependencies 包含前置步骤 ID'}

## 用户请求
${userRequest}

## 输出格式
严格 JSON：
{"description":"任务描述","steps":[{"id":"step1","name":"名称","tool":"工具名","params":{},"dependencies":[],"description":"步骤描述"}]}`;
  }

  /**
   * 解析 + 校验
   */
  private parseAndValidate(response: string, maxSteps: number): TaskPlan {
    // 清理响应
    let cleaned = response
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    // 解析 JSON
    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      // 尝试提取 JSON
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          parsed = JSON.parse(match[0]);
        } catch {
          throw new Error('Failed to parse JSON from response');
        }
      } else {
        throw new Error('No valid JSON found in response');
      }
    }

    // Schema 校验
    const validation = validateTaskPlan(parsed, maxSteps);
    if (!validation.valid) {
      throw new Error(`Validation failed: ${validation.error}`);
    }

    return parsed as TaskPlan;
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * 简单 LLM 调用器实现
 */
export class SimpleLLMCaller implements LLMCaller {
  private apiKey: string;
  private baseUrl: string;
  private model: string;

  constructor(config: {
    apiKey: string;
    baseUrl?: string;
    model?: string;
  }) {
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl || 'https://api.openai.com/v1';
    // 去掉 provider 前缀（如 "arkcode/deepseek-v4-flash" → "deepseek-v4-flash"）
    const rawModel = config.model || 'tc-code-latest';
    this.model = rawModel.includes('/') ? rawModel.split('/').pop()! : rawModel;
  }

  async call(prompt: string, options: Record<string, any> = {}): Promise<string> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: options.temperature || 0.3,
        max_tokens: options.max_tokens || 2000,
        response_format: { type: "json_object" }
      })
    });

    if (!response.ok) {
      throw new Error(`LLM API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    return data.choices[0]?.message?.content || '';
  }
}

export default TaskDecomposer;