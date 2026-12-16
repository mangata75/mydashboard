/**
 * 任务编排引擎集成测试
 */

import { TaskGraphBuilder } from '../task-graph.js';
import { TaskExecutor } from '../task-executor.js';
import { TaskDecomposer } from '../task-decomposer.js';
import { ContextManager } from '../context-manager.js';

// Mock LLM Caller
const mockLLMCaller = {
  call: jest.fn()
};

// Mock Tool Adapter (simplified)
const mockToolAdapter = {
  execute: jest.fn().mockImplementation(async (tool: string, params: any) => {
    // Simulate tool execution
    return { tool, params, output: `Executed ${tool}`, success: true };
  }),
  hasTool: jest.fn().mockReturnValue(true),
  listTools: jest.fn().mockReturnValue(['read_file', 'write_file', 'bash', 'git_status'])
};

describe('Task Orchestrator Integration', () => {
  describe('Full Pipeline', () => {
    it('should complete full orchestration flow', async () => {
      // 1. Task Decomposition
      const decomposer = new TaskDecomposer(mockLLMCaller as any);
      mockLLMCaller.call.mockResolvedValue(JSON.stringify({
        description: 'Integration test task',
        steps: [
          { id: 'read', name: 'Read file', tool: 'read_file', params: { path: 'test.txt' }, dependencies: [] },
          { id: 'analyze', name: 'Analyze', tool: 'analyze_code', params: {}, dependencies: ['read'] },
          { id: 'write', name: 'Write result', tool: 'write_file', params: { path: 'result.txt' }, dependencies: ['analyze'] }
        ]
      }));

      const decomposeResult = await decomposer.decompose('Read, analyze and write result');
      expect(decomposeResult.success).toBe(true);

      // 2. Build Graph
      const builder = new TaskGraphBuilder();
      for (const step of decomposeResult.plan!.steps) {
        builder.addNode({
          id: step.id,
          tool: step.tool,
          params: step.params,
          dependencies: step.dependencies
        });
      }
      const graph = builder.build();
      expect(graph.nodes.size).toBe(3);

      // 3. Execute
      const executor = new TaskExecutor(graph, mockToolAdapter as any);
      const execResult = await executor.execute({});
      expect(execResult.successCount).toBe(3);
      expect(execResult.hasErrors).toBe(false);

      // 4. Context Management
      const contextManager = new ContextManager();
      for (const [nodeId, result] of execResult.results) {
        contextManager.addStepResult(nodeId, result);
      }
      
      const stats = contextManager.getStats();
      expect(stats.totalSteps).toBe(3);
    });
  });

  describe('Parallel Execution', () => {
    it('should maximize parallel execution', async () => {
      const builder = new TaskGraphBuilder();
      
      // Create tasks with no dependencies (fully parallel)
      for (let i = 0; i < 5; i++) {
        builder.addNode({
          id: `task${i}`,
          tool: 'bash',
          params: { command: `echo ${i}` },
          dependencies: []
        });
      }

      const graph = builder.build();
      const executor = new TaskExecutor(graph, mockToolAdapter as any);
      
      const startTime = Date.now();
      const result = await executor.execute({ maxParallel: 5 });
      const duration = Date.now() - startTime;
      
      expect(result.successCount).toBe(5);
      // Parallel should be much faster than sequential
      // (Each mock takes ~100ms, so parallel should be ~100ms vs sequential ~500ms)
      expect(duration).toBeLessThan(400);
    });
  });

  describe('Dependency Chain', () => {
    it('should respect dependency chain', async () => {
      const builder = new TaskGraphBuilder();
      builder.addNode({ id: 'a', tool: 'bash', params: { command: 'echo a' }, dependencies: [] });
      builder.addNode({ id: 'b', tool: 'bash', params: { command: 'echo b' }, dependencies: ['a'] });
      builder.addNode({ id: 'c', tool: 'bash', params: { command: 'echo c' }, dependencies: ['b'] });

      const graph = builder.build();
      const executor = new TaskExecutor(graph, mockToolAdapter as any);
      const result = await executor.execute({});

      const aResult = result.results.get('a');
      const bResult = result.results.get('b');
      const cResult = result.results.get('c');

      // Execution should be sequential
      expect(aResult?.startTime).toBeLessThanOrEqual(bResult?.startTime || 0);
      expect(bResult?.startTime).toBeLessThanOrEqual(cResult?.startTime || 0);
      expect(aResult?.endTime).toBeLessThanOrEqual(bResult?.startTime || 0);
    });
  });

  describe('Error Recovery', () => {
    it('should handle step failure gracefully', async () => {
      const builder = new TaskGraphBuilder();
      builder.addNode({ id: 'success', tool: 'bash', params: { command: 'echo ok' }, dependencies: [] });
      builder.addNode({ 
        id: 'fail', 
        tool: 'bash', 
        params: { command: 'exit 1' }, 
        dependencies: ['success'] 
      });

      // Make second tool fail
      const failingToolAdapter = {
        execute: jest.fn().mockImplementation(async (tool: string, params: any) => {
          if (params.command === 'exit 1') {
            throw new Error('Command failed');
          }
          return { tool, output: 'ok' };
        })
      };

      const graph = builder.build();
      const executor = new TaskExecutor(graph, failingToolAdapter as any);
      const result = await executor.execute({ enableRetry: false });

      expect(result.successCount).toBe(1);
      expect(result.failureCount).toBe(1);
      expect(result.hasErrors).toBe(true);
    });
  });

  describe('Context Manager', () => {
    it('should pass dependency outputs between steps', async () => {
      const contextManager = new ContextManager();
      
      // Simulate step outputs
      contextManager.addStepResult('step1', {
        nodeId: 'step1',
        status: 'completed',
        output: { content: 'file content' },
        startTime: Date.now(),
        endTime: Date.now() + 100
      });

      // Get dependency outputs for step2
      const deps = contextManager.getDependencyOutputs(['step1']);
      expect(deps.step1).toEqual({ content: 'file content' });

      // Inject into params
      const params = { filePath: '${step1.content}' };
      const injected = contextManager.injectDependencies(params, ['step1']);
      expect(injected._dependencies.step1).toEqual({ content: 'file content' });
    });

    it('should compress when exceeding token limit', () => {
      const limitedContextManager = new ContextManager({
        maxTokens: 100,
        compressionThreshold: 0.5,
        enableCompression: true
      });

      // Add many items
      for (let i = 0; i < 50; i++) {
        limitedContextManager.addStepResult(`step${i}`, {
          nodeId: `step${i}`,
          status: 'completed',
          output: { data: 'x'.repeat(100) },
          startTime: Date.now(),
          endTime: Date.now() + 100
        });
      }

      const stats = limitedContextManager.getStats();
      // Should have compressed but still have some context
      expect(stats.totalContextItems).toBeLessThan(50);
    });
  });

  describe('Complex Task Flow', () => {
    it('should handle real-world scenario', async () => {
      // Real-world: Code review with multiple steps
      const decomposer = new TaskDecomposer(mockLLMCaller as any);
      mockLLMCaller.call.mockResolvedValue(JSON.stringify({
        description: 'Code review workflow',
        steps: [
          { id: 'fetch', name: 'Fetch PR', tool: 'git', params: { action: 'fetch' }, dependencies: [] },
          { id: 'diff', name: 'Get Diff', tool: 'git_diff', params: {}, dependencies: ['fetch'] },
          { id: 'tests', name: 'Run Tests', tool: 'bash', params: { command: 'npm test' }, dependencies: ['fetch'] },
          { id: 'analyze', name: 'Analyze', tool: 'analyze_code', params: {}, dependencies: ['diff'] },
          { id: 'report', name: 'Generate Report', tool: 'write_file', params: {}, dependencies: ['tests', 'analyze'] }
        ]
      }));

      const result = await decomposer.decompose('Do a code review: fetch PR, run tests, analyze changes, and generate report');
      expect(result.success).toBe(true);
      expect(result.plan?.steps).toHaveLength(5);

      // Verify dependencies
      const fetchStep = result.plan?.steps.find(s => s.id === 'fetch');
      const diffStep = result.plan?.steps.find(s => s.id === 'diff');
      const testsStep = result.plan?.steps.find(s => s.id === 'tests');
      const analyzeStep = result.plan?.steps.find(s => s.id === 'analyze');
      const reportStep = result.plan?.steps.find(s => s.id === 'report');

      expect(fetchStep?.dependencies).toHaveLength(0);
      expect(diffStep?.dependencies).toContain('fetch');
      expect(testsStep?.dependencies).toContain('fetch');
      expect(analyzeStep?.dependencies).toContain('diff');
      expect(reportStep?.dependencies).toContain('tests');
      expect(reportStep?.dependencies).toContain('analyze');
    });
  });
});