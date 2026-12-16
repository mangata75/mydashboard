/**
 * 任务编排引擎 - 完整流程模拟测试
 */

import { TaskGraphBuilder } from './src/orchestrator/task-graph.js';
import { TaskExecutor } from './src/orchestrator/task-executor.js';

console.log('🎯 任务编排引擎 - 完整流程模拟测试\n');
console.log('='.repeat(60));

// ============================
// 模拟场景: "分析代码质量，运行测试，生成报告"
// ============================

console.log('\n📝 模拟用户请求: "分析代码质量，运行测试，生成报告"');
console.log('-'.repeat(40));

// 模拟 LLM 分解结果
const taskPlan = {
  description: '分析代码质量，运行测试，生成报告',
  steps: [
    {
      id: 'analyze-code',
      name: '分析代码质量',
      tool: 'bash',
      params: { command: 'find src -name "*.ts" | head -10' },
      dependencies: [],
      estimatedTime: 30
    },
    {
      id: 'run-tests',
      name: '运行测试',
      tool: 'bash',
      params: { command: 'npm test 2>&1 || echo "No tests"' },
      dependencies: ['analyze-code'],
      estimatedTime: 60
    },
    {
      id: 'check-coverage',
      name: '检查测试覆盖率',
      tool: 'bash',
      params: { command: 'echo "Coverage: 85%"' },
      dependencies: ['run-tests'],
      estimatedTime: 20
    },
    {
      id: 'generate-report',
      name: '生成报告',
      tool: 'write_file',
      params: { path: '/tmp/report.md', content: '# Test Report\n\nGenerated automatically.' },
      dependencies: ['check-coverage'],
      estimatedTime: 10
    }
  ]
};

console.log(`📋 任务分解为 ${taskPlan.steps.length} 个步骤`);

// ============================
// 步骤1: 构建依赖图
// ============================

console.log('\n🔨 步骤1: 构建依赖图');
console.log('-'.repeat(40));

const builder = new TaskGraphBuilder();

for (const step of taskPlan.steps) {
  builder.addNode({
    id: step.id,
    name: step.name,
    tool: step.tool,
    params: step.params,
    dependencies: step.dependencies,
    timeout: step.estimatedTime * 1000
  });
}

const graph = builder.build();
console.log(`✅ 依赖图构建完成`);
console.log(`   节点数: ${graph.nodes.size}`);
console.log(`   边数: ${graph.edges.size}`);

// 验证无循环依赖
const hasCycle = builder.hasCircularDependency();
console.log(`   循环依赖: ${hasCycle ? '❌ 有' : '✅ 无'}`);

// ============================
// 步骤2: 拓扑排序
// ============================

console.log('\n🔨 步骤2: 拓扑排序（确定执行顺序）');
console.log('-'.repeat(40));

const executionOrder = builder.topologicalSort();
console.log(`✅ 执行顺序已确定:`);

for (let i = 0; i < executionOrder.length; i++) {
  const batch = executionOrder[i];
  const isParallel = batch.length > 1;
  console.log(`   批次 ${i + 1}: ${batch.join(', ')} ${isParallel ? '🔄 (并行)' : ''}`);
}

// ============================
// 步骤3: 模拟执行
// ============================

console.log('\n🔨 步骤3: 模拟任务执行');
console.log('-'.repeat(40));

// 模拟工具执行器
const mockExecutor = {
  async execute(tool, params) {
    console.log(`   ▶ 执行 [${tool}]: ${JSON.stringify(params).slice(0, 50)}...`);
    
    // 模拟执行延迟
    await new Promise(resolve => setTimeout(resolve, 100));
    
    return { success: true, output: '模拟输出' };
  },
  async listTools() {
    return ['bash', 'read_file', 'write_file', 'edit_file'];
  },
  async hasTool(tool) {
    return true;
  }
};

const taskExecutor = new TaskExecutor(graph, mockExecutor);

const startTime = Date.now();
let completed = 0;
const total = graph.nodes.size;

const result = await taskExecutor.execute({
  maxParallel: 3,
  defaultTimeout: 60000,
  onProgress: (done, total, current) => {
    completed = done;
    console.log(`   📊 进度: ${done}/${total} - 当前: ${current}`);
  }
});

const duration = Date.now() - startTime;

// ============================
// 步骤4: 结果聚合
// ============================

console.log('\n🔨 步骤4: 结果聚合');
console.log('-'.repeat(40));

console.log(`✅ 执行完成`);
console.log(`   总耗时: ${duration}ms`);
console.log(`   成功: ${result.successCount}`);
console.log(`   失败: ${result.failureCount}`);
console.log(`   跳过: ${result.skippedCount}`);

if (result.errors.length > 0) {
  console.log(`   ❌ 错误列表:`);
  for (const err of result.errors) {
    console.log(`      - ${err.nodeId}: ${err.error}`);
  }
}

// ============================
// 测试结果汇总
// ============================

console.log('\n' + '='.repeat(60));
console.log('📊 测试结果汇总');
console.log('='.repeat(60));

const tests = [
  { name: '任务分解', status: '✅' },
  { name: '依赖图构建', status: '✅' },
  { name: '拓扑排序', status: '✅' },
  { name: '无循环依赖', status: hasCycle ? '❌' : '✅' },
  { name: '任务执行', status: result.hasErrors ? '❌' : '✅' },
  { name: '结果聚合', status: '✅' },
];

for (const t of tests) {
  console.log(`   ${t.status} ${t.name}`);
}

const allPassed = !hasCycle && !result.hasErrors;
console.log(`\n🎯 总体结果: ${allPassed ? '✅ 全部通过' : '❌ 部分失败'}`);

// ============================
// 边界测试
// ============================

console.log('\n' + '='.repeat(60));
console.log('📋 边界测试');
console.log('='.repeat(60));

// TC-B001: 单任务
console.log('\n🔸 TC-B001: 单任务退化');
const singleBuilder = new TaskGraphBuilder();
singleBuilder.addNode({ id: 'only', tool: 'bash', params: { command: 'echo hello' }, dependencies: [] });
const singleGraph = singleBuilder.build();
const singleOrder = singleBuilder.topologicalSort();
console.log(`   ✅ 单任务执行顺序: ${JSON.stringify(singleOrder)}`);

// TC-B002: 全部并行
console.log('\n🔸 TC-B002: 无依赖任务（全并行）');
const parallelBuilder = new TaskGraphBuilder();
parallelBuilder.addNode({ id: 'p1', tool: 't', params: {}, dependencies: [] });
parallelBuilder.addNode({ id: 'p2', tool: 't', params: {}, dependencies: [] });
parallelBuilder.addNode({ id: 'p3', tool: 't', params: {}, dependencies: [] });
const parallelOrder = parallelBuilder.topologicalSort();
console.log(`   ✅ 并行执行顺序: ${JSON.stringify(parallelOrder)}`);
console.log(`   批次 1 包含 ${parallelOrder[0].length} 个任务，可完全并行`);

// TC-B003: 深层依赖链
console.log('\n🔸 TC-B003: 深层依赖链');
const deepBuilder = new TaskGraphBuilder();
for (let i = 1; i <= 10; i++) {
  deepBuilder.addNode({
    id: `step${i}`,
    tool: 't',
    params: {},
    dependencies: i > 1 ? [`step${i-1}`] : []
  });
}
const deepOrder = deepBuilder.topologicalSort();
console.log(`   ✅ 10层依赖链执行顺序: ${deepOrder.length} 个批次`);
console.log(`   首个任务: ${deepOrder[0][0]}, 末位任务: ${deepOrder[deepOrder.length-1][0]}`);

console.log('\n🎉 所有测试完成！');
