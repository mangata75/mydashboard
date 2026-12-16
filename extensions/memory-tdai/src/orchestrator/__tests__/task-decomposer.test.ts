/**
 * Task Decomposer 单元测试
 */

import { TaskDecomposer } from '../task-decomposer.js';

describe('TaskDecomposer', () => {
  let decomposer: TaskDecomposer;

  // Mock LLM Caller
  const mockLLMCaller = {
    call: jest.fn()
  };

  beforeEach(() => {
    decomposer = new TaskDecomposer(mockLLMCaller as any);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('decompose', () => {
    it('should decompose simple task', async () => {
      mockLLMCaller.call.mockResolvedValue(JSON.stringify({
        description: 'Test task',
        steps: [
          { id: 'step1', name: 'Read', tool: 'read_file', params: { path: 'a.txt' }, dependencies: [] },
          { id: 'step2', name: 'Write', tool: 'write_file', params: { path: 'b.txt' }, dependencies: ['step1'] }
        ]
      }));

      const result = await decomposer.decompose('Read a.txt and write to b.txt');

      expect(result.success).toBe(true);
      expect(result.plan?.steps).toHaveLength(2);
      expect(result.retryCount).toBe(0);
    });

    it('should handle complex task with parallel dependencies', async () => {
      mockLLMCaller.call.mockResolvedValue(JSON.stringify({
        description: 'Complex task',
        steps: [
          { id: 'step1', name: 'Fetch', tool: 'bash', params: { command: 'git fetch' }, dependencies: [] },
          { id: 'step2', name: 'Diff', tool: 'git_diff', params: {}, dependencies: ['step1'] },
          { id: 'step3', name: 'Status', tool: 'git_status', params: {}, dependencies: ['step1'] },
          { id: 'step4', name: 'Report', tool: 'analyze_code', params: {}, dependencies: ['step2', 'step3'] }
        ]
      }));

      const result = await decomposer.decompose('Get git status and diff, then analyze');

      expect(result.success).toBe(true);
      expect(result.plan?.steps).toHaveLength(4);
      // step2 and step3 should both depend on step1
      expect(result.plan?.steps[1].dependencies).toContain('step1');
      expect(result.plan?.steps[2].dependencies).toContain('step1');
    });

    it('should retry on invalid JSON', async () => {
      mockLLMCaller.call
        .mockRejectedValueOnce(new Error('Invalid JSON'))
        .mockResolvedValueOnce(JSON.stringify({
          description: 'Retry task',
          steps: [{ id: 's1', name: 'Test', tool: 'bash', params: {}, dependencies: [] }]
        }));

      const result = await decomposer.decompose('Simple task', { maxRetries: 2 });

      expect(result.success).toBe(true);
      expect(result.retryCount).toBe(1);
    });

    it('should fail after max retries', async () => {
      mockLLMCaller.call.mockRejectedValue(new Error('LLM Error'));

      const result = await decomposer.decompose('Task', { maxRetries: 1 });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.retryCount).toBe(1);
    });
  });

  describe('validatePlan', () => {
    it('should reject empty steps', async () => {
      mockLLMCaller.call.mockResolvedValue(JSON.stringify({
        description: 'Empty',
        steps: []
      }));

      const result = await decomposer.decompose('Test');
      expect(result.success).toBe(false);
      expect(result.error).toContain('No steps');
    });

    it('should reject circular dependencies', async () => {
      mockLLMCaller.call.mockResolvedValue(JSON.stringify({
        description: 'Circular',
        steps: [
          { id: 'a', name: 'A', tool: 'bash', params: {}, dependencies: ['b'] },
          { id: 'b', name: 'B', tool: 'bash', params: {}, dependencies: ['a'] }
        ]
      }));

      const result = await decomposer.decompose('Test');
      expect(result.success).toBe(false);
      expect(result.error).toContain('Circular');
    });

    it('should reject invalid tool', async () => {
      mockLLMCaller.call.mockResolvedValue(JSON.stringify({
        description: 'Invalid',
        steps: [
          { id: 's1', name: 'Bad', tool: 'nonexistent_tool', params: {}, dependencies: [] }
        ]
      }));

      const result = await decomposer.decompose('Test');
      expect(result.success).toBe(false);
      expect(result.error).toContain('Invalid tool');
    });
  });

  describe('estimateComplexity', () => {
    it('should detect simple task', () => {
      expect(decomposer.estimateComplexity('你好')).toBe('simple');
      expect(decomposer.estimateComplexity('显示当前时间')).toBe('simple');
    });

    it('should detect medium complexity', () => {
      expect(decomposer.estimateComplexity('分析代码质量和性能')).toBe('medium');
    });

    it('should detect complex task', () => {
      expect(decomposer.estimateComplexity('首先分析代码结构，然后运行测试，最后生成报告')).toBe('complex');
      expect(decomposer.estimateComplexity('a'.repeat(200))).toBe('complex');
    });
  });

  describe('retry delay', () => {
    it('should have exponential backoff', async () => {
      const startTimes: number[] = [];
      
      mockLLMCaller.call
        .mockImplementation(() => {
          startTimes.push(Date.now());
          if (startTimes.length < 3) {
            throw new Error('Retry');
          }
          return JSON.stringify({ description: 'Success', steps: [] });
        });

      await decomposer.decompose('Test', { maxRetries: 3, retryDelay: 100 });

      // Second call should be at least 100ms after first
      expect(startTimes[1] - startTimes[0]).toBeGreaterThanOrEqual(90);
    });
  });
});