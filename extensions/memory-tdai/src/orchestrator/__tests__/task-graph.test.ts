/**
 * Task Graph 单元测试
 */

import { TaskGraphBuilder } from '../task-graph.js';

describe('TaskGraphBuilder', () => {
  let builder: TaskGraphBuilder;

  beforeEach(() => {
    builder = new TaskGraphBuilder();
  });

  describe('addNode', () => {
    it('should add a node successfully', () => {
      builder.addNode({
        id: 'step1',
        tool: 'read_file',
        params: { path: 'test.txt' },
        dependencies: []
      });

      expect(builder.getNodeCount()).toBe(1);
      expect(builder.hasNode('step1')).toBe(true);
    });

    it('should throw error for duplicate node id', () => {
      builder.addNode({
        id: 'step1',
        tool: 'read_file',
        params: {},
        dependencies: []
      });

      expect(() => {
        builder.addNode({
          id: 'step1',
          tool: 'bash',
          params: {},
          dependencies: []
        });
      }).toThrow('already exists');
    });
  });

  describe('topologicalSort', () => {
    it('should return correct order for sequential dependencies', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: [] });
      builder.addNode({ id: 'b', tool: 't', params: {}, dependencies: ['a'] });
      builder.addNode({ id: 'c', tool: 't', params: {}, dependencies: ['b'] });

      const order = builder.topologicalSort();

      expect(order).toEqual([['a'], ['b'], ['c']]);
    });

    it('should group parallel tasks correctly', () => {
      builder.addNode({ id: 'root', tool: 't', params: {}, dependencies: [] });
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: ['root'] });
      builder.addNode({ id: 'b', tool: 't', params: {}, dependencies: ['root'] });
      builder.addNode({ id: 'c', tool: 't', params: {}, dependencies: ['a', 'b'] });

      const order = builder.topologicalSort();

      expect(order[0]).toEqual(['root']);
      expect(order[1]).toContain('a');
      expect(order[1]).toContain('b');
      expect(order[2]).toEqual(['c']);
    });

    it('should throw error for circular dependency', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: ['c'] });
      builder.addNode({ id: 'b', tool: 't', params: {}, dependencies: ['a'] });
      builder.addNode({ id: 'c', tool: 't', params: {}, dependencies: ['b'] });

      expect(() => builder.topologicalSort()).toThrow('Circular dependency');
    });
  });

  describe('hasCircularDependency', () => {
    it('should return false for acyclic graph', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: [] });
      builder.addNode({ id: 'b', tool: 't', params: {}, dependencies: ['a'] });

      expect(builder.hasCircularDependency()).toBe(false);
    });

    it('should return true for cyclic graph', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: ['c'] });
      builder.addNode({ id: 'b', tool: 't', params: {}, dependencies: ['a'] });
      builder.addNode({ id: 'c', tool: 't', params: {}, dependencies: ['b'] });

      expect(builder.hasCircularDependency()).toBe(true);
    });

    it('should return true for self-loop', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: ['a'] });

      expect(builder.hasCircularDependency()).toBe(true);
    });
  });

  describe('getCircularDependencyPath', () => {
    it('should return null for acyclic graph', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: [] });
      builder.addNode({ id: 'b', tool: 't', params: {}, dependencies: ['a'] });

      expect(builder.getCircularDependencyPath()).toBeNull();
    });

    it('should return path for simple cycle', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: ['b'] });
      builder.addNode({ id: 'b', tool: 't', params: {}, dependencies: ['a'] });

      const path = builder.getCircularDependencyPath();
      expect(path).toContain('a');
      expect(path).toContain('b');
    });
  });

  describe('getDependencies', () => {
    it('should return dependencies for a node', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: [] });
      builder.addNode({ id: 'b', tool: 't', params: {}, dependencies: ['a', 'root'] });
      builder.addNode({ id: 'root', tool: 't', params: {}, dependencies: [] });

      const deps = builder.getDependencies('b');
      expect(deps).toContain('a');
      expect(deps).toContain('root');
      expect(deps).toHaveLength(2);
    });

    it('should return empty array for node with no dependencies', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: [] });

      expect(builder.getDependencies('a')).toEqual([]);
    });
  });

  describe('fromTaskPlan', () => {
    it('should create graph from task plan', () => {
      const steps = [
        { id: 'step1', tool: 'read_file', params: { path: 'a.txt' }, dependencies: [] },
        { id: 'step2', tool: 'read_file', params: { path: 'b.txt' }, dependencies: [] },
        { id: 'step3', tool: 'analyze', params: {}, dependencies: ['step1', 'step2'] }
      ];

      const graph = TaskGraphBuilder.fromTaskPlan(steps);

      expect(graph.nodes.size).toBe(3);
      expect(graph.edges.get('step3')).toContain('step1');
      expect(graph.edges.get('step3')).toContain('step2');
    });
  });

  describe('clear', () => {
    it('should clear all nodes and edges', () => {
      builder.addNode({ id: 'a', tool: 't', params: {}, dependencies: [] });
      builder.clear();

      expect(builder.getNodeCount()).toBe(0);
      expect(builder.hasNode('a')).toBe(false);
    });
  });
});