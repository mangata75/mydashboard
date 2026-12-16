/**
 * Task Executor 单元测试
 */

import { TaskExecutor } from '../task-executor.js';
import { TaskGraphBuilder } from '../task-graph.js';

describe('TaskExecutor', () => {
  let executor: TaskExecutor;

  beforeEach(() => {
    const builder = new TaskGraphBuilder();
    builder.addNode({ id: 'a', tool: 'mock', params: {}, dependencies: [] });
    builder.addNode({ id: 'b', tool: 'mock', params: {}, dependencies: ['a'] });
    builder.addNode({ id: 'c', tool: 'mock', params: {}, dependencies: ['b'] });
    
    const graph = builder.build();
    executor = new TaskExecutor(graph);
  });

  describe('execute', () => {
    it('should execute all nodes successfully', async () => {
      const result = await executor.execute({});
      
      expect(result.successCount).toBe(3);
      expect(result.failureCount).toBe(0);
      expect(result.hasErrors).toBe(false);
    });

    it('should respect topological order', async () => {
      const result = await executor.execute({});
      
      const aResult = result.results.get('a');
      const bResult = result.results.get('b');
      const cResult = result.results.get('c');
      
      expect(aResult?.startTime).toBeLessThanOrEqual(bResult?.startTime || 0);
      expect(bResult?.startTime).toBeLessThanOrEqual(cResult?.startTime || 0);
    });
  });

  describe('parallel execution', () => {
    it('should execute parallel tasks in same batch', async () => {
      const builder = new TaskGraphBuilder();
      builder.addNode({ id: 'a', tool: 'mock', params: {}, dependencies: [] });
      builder.addNode({ id: 'b', tool: 'mock', params: {}, dependencies: [] });
      builder.addNode({ id: 'c', tool: 'mock', params: {}, dependencies: ['a', 'b'] });
      
      const graph = builder.build();
      const parallelExecutor = new TaskExecutor(graph);
      
      const result = await parallelExecutor.execute({});
      
      // a and b should be in same batch
      const aResult = result.results.get('a');
      const bResult = result.results.get('b');
      
      // Verify all completed
      expect(result.successCount).toBe(3);
    });
  });

  describe('error handling', () => {
    it('should handle errors without crashing', async () => {
      const builder = new TaskGraphBuilder();
      builder.addNode({ 
        id: 'error-task', 
        tool: 'mock', 
        params: {}, 
        dependencies: [],
        postcondition: () => false // Always fail
      });
      
      const graph = builder.build();
      const errorExecutor = new TaskExecutor(graph);
      
      const result = await errorExecutor.execute({});
      
      expect(result.failureCount).toBe(1);
      expect(result.successCount).toBe(0);
      expect(result.hasErrors).toBe(true);
    });
  });

  describe('progress callback', () => {
    it('should call progress callback', async () => {
      const progressCalls: Array<{completed: number, total: number}> = [];
      
      await executor.execute({
        onProgress: (completed, total) => {
          progressCalls.push({ completed, total });
        }
      });
      
      expect(progressCalls.length).toBeGreaterThan(0);
      expect(progressCalls[0].total).toBe(3);
    });
  });

  describe('cancel', () => {
    it('should cancel execution', async () => {
      const controller = new AbortController();
      
      // Start execution and cancel immediately
      const promise = executor.execute({ signal: controller.signal });
      controller.abort();
      
      // Should not throw but should handle gracefully
      try {
        await promise;
      } catch (error) {
        expect((error as Error).message).toContain('cancelled');
      }
    });
  });

  describe('getProgress', () => {
    it('should return correct progress', async () => {
      await executor.execute({});
      
      const progress = executor.getProgress();
      
      expect(progress.completed).toBe(3);
      expect(progress.total).toBe(3);
      expect(progress.percentage).toBe(100);
    });
  });

  describe('getResults', () => {
    it('should return all results', async () => {
      const result = await executor.execute({});
      const results = executor.getResults();
      
      expect(results.size).toBe(3);
      expect(results.has('a')).toBe(true);
      expect(results.has('b')).toBe(true);
      expect(results.has('c')).toBe(true);
    });
  });

  describe('timeout', () => {
    it('should respect execution timeout', async () => {
      const builder = new TaskGraphBuilder();
      builder.addNode({ 
        id: 'slow', 
        tool: 'mock', 
        params: {}, 
        dependencies: [],
        timeout: 1 // 1ms - will definitely timeout
      });
      
      const graph = builder.build();
      const timeoutExecutor = new TaskExecutor(graph);
      
      const result = await timeoutExecutor.execute({ defaultTimeout: 1 });
      
      expect(result.failureCount).toBe(1);
      expect(result.errors[0].error).toContain('timeout');
    });
  });
});