/**
 * 修复版测试脚本
 * 测试复杂度检测和任务分解的修复
 */

import { detectComplexity, COMPLEXITY_CONFIG } from './src/hooks/task-orchestrator-hook-fixed.js';
import { TaskDecomposer } from './src/orchestrator/task-decomposer-v2.js';

// 模拟 LLM Caller
class MockLLMCaller {
  private responseQueue: string[] = [];
  
  queueResponse(response: string) {
    this.responseQueue.push(response);
  }
  
  async call(prompt: string, options?: any): Promise<string> {
    if (this.responseQueue.length === 0) {
      throw new Error('No mock response queued');
    }
    return this.responseQueue.shift()!;
  }
}

console.log('========================================');
console.log('🧪 复杂度检测修复测试');
console.log('========================================\n');

// 测试用例
const testCases = [
  {
    name: '简单短句',
    text: '你好',
    expected: 'simple'
  },
  {
    name: '纯代码报错（应simple）',
    text: 'Error: Cannot find module "fs" at /app/index.js:10:5 Stack trace: ...',
    expected: 'simple'
  },
  {
    name: '中等长度（100-200字符）',
    text: '帮我分析一下这个项目的代码结构，看看有哪些可以优化的地方。需要检查主要模块的依赖关系和性能瓶颈。',
    expected: 'medium'
  },
  {
    name: '有步骤词（应medium）',
    text: '首先分析代码，然后找出问题，最后修复',
    expected: 'medium'
  },
  {
    name: '英文 Review（大小写）',
    text: 'Please review the code and check for any issues',
    expected: 'medium'
  },
  {
    name: '复杂任务（长+步骤词）',
    text: '首先分析这个代码库的架构，然后逐文件研究每个模块的实现细节，最后生成一份完整的报告。需要包含依赖关系、性能瓶颈、优化建议等内容。',
    expected: 'complex'
  },
  {
    name: '批量操作关键词',
    text: '批量处理这些文件，分析并且测试每个模块',
    expected: 'medium' // 或 complex 取决于长度
  },
  {
    name: '步骤词重复（应正确去重）',
    text: '首先首先首先然后然后最后', // 3个"首先"，去重后=1个
    expected: 'simple' // 因为去重后只有2个不同步骤词，但长度短
  }
];

let passed = 0;
let failed = 0;

for (const tc of testCases) {
  const result = detectComplexity(tc.text);
  const status = result === tc.expected ? '✅' : '❌';
  
  if (result === tc.expected) {
    passed++;
  } else {
    failed++;
  }
  
  console.log(`${status} ${tc.name}`);
  console.log(`   长度: ${tc.text.length}, 期望: ${tc.expected}, 实际: ${result}`);
  if (result !== tc.expected) {
    console.log(`   ⚠️  不匹配！`);
  }
  console.log();
}

console.log('========================================');
console.log(`📊 检测结果: ${passed}/${testCases.length} 通过, ${failed} 失败`);
console.log('========================================\n');

// 测试任务分解器
console.log('========================================');
console.log('🧪 任务分解器加固测试');
console.log('========================================\n');

const mockCaller = new MockLLMCaller();
const decomposer = new TaskDecomposer(mockCaller, { maxRetries: 1 });

// 测试 1: 正常 JSON 解析
console.log('Test 1: 正常 JSON 解析');
mockCaller.queueResponse(JSON.stringify({
  description: '测试任务',
  steps: [
    { id: 'step1', name: '读取', tool: 'read_file', params: { path: '/test' }, dependencies: [], description: '读取文件' },
    { id: 'step2', name: '分析', tool: 'analyze_code', params: {}, dependencies: ['step1'], description: '分析代码' }
  ]
}));

try {
  const result = await decomposer.decompose('分析代码', { maxSteps: 5 });
  console.log(result.success ? '✅ 解析成功' : `❌ 失败: ${result.error}`);
  if (result.success) {
    console.log(`   步骤数: ${result.plan!.steps.length}`);
    console.log(`   依赖关系: ${JSON.stringify(result.plan!.steps.map(s => ({ id: s.id, deps: s.dependencies })))}`);
  }
} catch (e) {
  console.log(`❌ 异常: ${e.message}`);
}
console.log();

// 测试 2: Markdown 代码块（应能清理）
console.log('Test 2: Markdown 代码块清理');
mockCaller.queueResponse('```json\n{"description":"test","steps":[{"id":"s1","name":"test","tool":"read_file","params":{},"dependencies":[],"description":"test"}]}\n```');

try {
  const result = await decomposer.decompose('test', { maxSteps: 5 });
  console.log(result.success ? '✅ Markdown 清理成功' : `❌ 失败: ${result.error}`);
} catch (e) {
  console.log(`❌ 异常: ${e.message}`);
}
console.log();

// 测试 3: 步数超限（应失败）
console.log('Test 3: 步数超限校验');
mockCaller.queueResponse(JSON.stringify({
  description: '超长任务',
  steps: Array(20).fill(null).map((_, i) => ({
    id: `step${i}`,
    name: `Step ${i}`,
    tool: 'read_file',
    params: {},
    dependencies: [],
    description: 'test'
  }))
}));

try {
  const result = await decomposer.decompose('test', { maxSteps: 10 });
  console.log(result.success ? '❌ 应该失败但没失败' : `✅ 正确拒绝: ${result.error}`);
} catch (e) {
  console.log(`✅ 正确抛出异常: ${e.message}`);
}
console.log();

// 测试 4: 循环依赖检测
console.log('Test 4: 循环依赖检测');
mockCaller.queueResponse(JSON.stringify({
  description: '循环依赖',
  steps: [
    { id: 'a', name: 'A', tool: 'read_file', params: {}, dependencies: ['b'], description: 'A' },
    { id: 'b', name: 'B', tool: 'read_file', params: {}, dependencies: ['a'], description: 'B' }
  ]
}));

try {
  const result = await decomposer.decompose('test', { maxSteps: 10 });
  console.log(result.success ? '❌ 应该检测到循环依赖' : `✅ 正确检测: ${result.error}`);
} catch (e) {
  console.log(`✅ 正确抛出异常: ${e.message}`);
}
console.log();

// 测试 5: ID 重复检测
console.log('Test 5: ID 重复检测');
mockCaller.queueResponse(JSON.stringify({
  description: '重复ID',
  steps: [
    { id: 'same', name: 'A', tool: 'read_file', params: {}, dependencies: [], description: 'A' },
    { id: 'same', name: 'B', tool: 'read_file', params: {}, dependencies: [], description: 'B' }
  ]
}));

try {
  const result = await decomposer.decompose('test', { maxSteps: 10 });
  console.log(result.success ? '❌ 应该检测到重复ID' : `✅ 正确检测: ${result.error}`);
} catch (e) {
  console.log(`✅ 正确抛出异常: ${e.message}`);
}
console.log();

// 测试 6: 未知工具名
console.log('Test 6: 未知工具名校验');
mockCaller.queueResponse(JSON.stringify({
  description: '未知工具',
  steps: [
    { id: 'step1', name: 'Test', tool: 'unknown_tool_xyz', params: {}, dependencies: [], description: 'test' }
  ]
}));

try {
  const result = await decomposer.decompose('test', { maxSteps: 10 });
  console.log(result.success ? '❌ 应该拒绝未知工具' : `✅ 正确拒绝: ${result.error}`);
} catch (e) {
  console.log(`✅ 正确抛出异常: ${e.message}`);
}
console.log();

// 测试 7: dependencies 为 null（应失败）
console.log('Test 7: dependencies 为 null');
mockCaller.queueResponse(JSON.stringify({
  description: 'null依赖',
  steps: [
    { id: 'step1', name: 'Test', tool: 'read_file', params: {}, dependencies: null, description: 'test' }
  ]
}));

try {
  const result = await decomposer.decompose('test', { maxSteps: 10 });
  console.log(result.success ? '❌ 应该拒绝 null dependencies' : `✅ 正确拒绝: ${result.error}`);
} catch (e) {
  console.log(`✅ 正确抛出异常: ${e.message}`);
}
console.log();

console.log('========================================');
console.log('✅ 测试完成');
console.log('========================================');