/**
 * Task Graph - 依赖图数据结构
 * 
 * 核心功能：
 * 1. 管理任务节点和依赖关系
 * 2. 拓扑排序（确定执行顺序）
 * 3. 循环依赖检测
 */

// ============================
// 类型定义
// ============================

/** 任务节点 */
export interface TaskNode {
  /** 唯一标识 */
  id: string;
  /** 显示名称 */
  name?: string;
  /** 执行的工具 */
  tool: string;
  /** 工具参数 */
  params: Record<string, any>;
  /** 依赖的任务ID列表 */
  dependencies: string[];
  /** 执行前检查 */
  precondition?: () => boolean | Promise<boolean>;
  /** 执行后验证 */
  postcondition?: (result: any) => boolean | Promise<boolean>;
  /** 超时时间（毫秒） */
  timeout?: number;
  /** 重试次数 */
  retries?: number;
  /** 元数据 */
  metadata?: Record<string, any>;
}

/** 任务执行状态 */
export type TaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';

/** 任务执行结果 */
export interface TaskResult {
  nodeId: string;
  status: TaskStatus;
  output?: any;
  error?: Error;
  startTime?: number;
  endTime?: number;
  retryCount?: number;
}

/** 依赖图 */
export interface TaskGraph {
  /** 所有节点 */
  nodes: Map<string, TaskNode>;
  /** 依赖关系（节点ID -> 依赖的节点ID集合） */
  edges: Map<string, Set<string>>;
  /** 反向依赖（用于快速查找依赖当前节点的任务） */
  reverseEdges: Map<string, Set<string>>;
}

// ============================
// TaskGraphBuilder 类
// ============================

export class TaskGraphBuilder {
  private nodes: Map<string, TaskNode> = new Map();
  private edges: Map<string, Set<string>> = new Map();
  private reverseEdges: Map<string, Set<string>> = new Map();

  /**
   * 添加任务节点
   */
  addNode(node: TaskNode): this {
    if (this.nodes.has(node.id)) {
      throw new Error(`Task node with id "${node.id}" already exists`);
    }
    
    this.nodes.set(node.id, node);
    this.edges.set(node.id, new Set(node.dependencies));
    this.reverseEdges.set(node.id, new Set());
    
    // 建立反向依赖关系
    for (const depId of node.dependencies) {
      if (!this.reverseEdges.has(depId)) {
        this.reverseEdges.set(depId, new Set());
      }
      this.reverseEdges.get(depId)!.add(node.id);
    }
    
    return this;
  }

  /**
   * 添加依赖关系
   */
  addEdge(fromId: string, toId: string): this {
    if (!this.nodes.has(fromId)) {
      throw new Error(`Task node "${fromId}" does not exist`);
    }
    if (!this.nodes.has(toId)) {
      throw new Error(`Task node "${toId}" does not exist`);
    }
    
    this.edges.get(fromId)!.add(toId);
    this.reverseEdges.get(toId)!.add(fromId);
    
    // 更新节点的依赖列表
    const node = this.nodes.get(fromId)!;
    if (!node.dependencies.includes(toId)) {
      node.dependencies.push(toId);
    }
    
    return this;
  }

  /**
   * 获取节点的依赖
   */
  getDependencies(nodeId: string): string[] {
    return Array.from(this.edges.get(nodeId) || []);
  }

  /**
   * 获取依赖某个节点的所有节点
   */
  getDependents(nodeId: string): string[] {
    return Array.from(this.reverseEdges.get(nodeId) || []);
  }

  /**
   * 检测循环依赖
   */
  hasCircularDependency(): boolean {
    const visited = new Set<string>();
    const recursionStack = new Set<string>();
    
    const dfs = (nodeId: string): boolean => {
      if (recursionStack.has(nodeId)) {
        return true; // 发现循环
      }
      if (visited.has(nodeId)) {
        return false;
      }
      
      visited.add(nodeId);
      recursionStack.add(nodeId);
      
      for (const dep of this.edges.get(nodeId) || []) {
        if (dfs(dep)) {
          return true;
        }
      }
      
      recursionStack.delete(nodeId);
      return false;
    };
    
    for (const nodeId of this.nodes.keys()) {
      if (dfs(nodeId)) {
        return true;
      }
    }
    
    return false;
  }

  /**
   * 获取循环依赖路径（用于错误报告）
   */
  getCircularDependencyPath(): string[] | null {
    const visited = new Set<string>();
    const recursionStack = new Set<string>();
    const path: string[] = [];
    
    const dfs = (nodeId: string): string[] | null => {
      if (recursionStack.has(nodeId)) {
        // 找到循环，返回路径
        const cycleStart = path.indexOf(nodeId);
        return [...path.slice(cycleStart), nodeId];
      }
      if (visited.has(nodeId)) {
        return null;
      }
      
      visited.add(nodeId);
      recursionStack.add(nodeId);
      path.push(nodeId);
      
      for (const dep of this.edges.get(nodeId) || []) {
        const cycle = dfs(dep);
        if (cycle) {
          return cycle;
        }
      }
      
      path.pop();
      recursionStack.delete(nodeId);
      return null;
    };
    
    for (const nodeId of this.nodes.keys()) {
      const cycle = dfs(nodeId);
      if (cycle) {
        return cycle;
      }
    }
    
    return null;
  }

  /**
   * 拓扑排序 - Kahn算法
   * 返回并行批次，同一批次内的任务可以并行执行
   */
  topologicalSort(): string[][] {
    if (this.hasCircularDependency()) {
      const cycle = this.getCircularDependencyPath();
      throw new Error(`Circular dependency detected: ${cycle?.join(' -> ')}`);
    }
    
    // 计算入度
    const inDegree = new Map<string, number>();
    for (const [id, node] of this.nodes) {
      inDegree.set(id, node.dependencies.length);
    }
    
    const result: string[][] = [];
    let currentLevel = Array.from(this.nodes.keys())
      .filter(id => inDegree.get(id) === 0);
    
    while (currentLevel.length > 0) {
      result.push([...currentLevel]);
      const nextLevel: string[] = [];
      
      for (const nodeId of currentLevel) {
        // 获取依赖此节点的所有节点
        const dependents = this.reverseEdges.get(nodeId) || new Set();
        
        for (const dependent of dependents) {
          const newDegree = (inDegree.get(dependent) || 0) - 1;
          inDegree.set(dependent, newDegree);
          
          if (newDegree === 0) {
            nextLevel.push(dependent);
          }
        }
      }
      
      currentLevel = nextLevel;
    }
    
    // 检查是否所有节点都被处理
    if (result.flat().length !== this.nodes.size) {
      throw new Error('Topological sort failed: some nodes could not be scheduled');
    }
    
    return result;
  }

  /**
   * 获取图中所有节点
   */
  getNodes(): TaskNode[] {
    return Array.from(this.nodes.values());
  }

  /**
   * 获取节点数量
   */
  getNodeCount(): number {
    return this.nodes.size;
  }

  /**
   * 获取边数量
   */
  getEdgeCount(): number {
    let count = 0;
    for (const deps of this.edges.values()) {
      count += deps.size;
    }
    return count;
  }

  /**
   * 检查节点是否存在
   */
  hasNode(nodeId: string): boolean {
    return this.nodes.has(nodeId);
  }

  /**
   * 获取节点
   */
  getNode(nodeId: string): TaskNode | undefined {
    return this.nodes.get(nodeId);
  }

  /**
   * 构建最终的 TaskGraph
   */
  build(): TaskGraph {
    if (this.hasCircularDependency()) {
      const cycle = this.getCircularDependencyPath();
      throw new Error(`Cannot build graph with circular dependency: ${cycle?.join(' -> ')}`);
    }
    
    return {
      nodes: new Map(this.nodes),
      edges: new Map(this.edges),
      reverseEdges: new Map(this.reverseEdges)
    };
  }

  /**
   * 从任务计划构建图（便捷方法）
   */
  static fromTaskPlan(steps: Array<{
    id: string;
    tool: string;
    params?: Record<string, any>;
    dependencies?: string[];
  }>): TaskGraph {
    const builder = new TaskGraphBuilder();
    
    for (const step of steps) {
      builder.addNode({
        id: step.id,
        tool: step.tool,
        params: step.params || {},
        dependencies: step.dependencies || [],
        retries: 0
      });
    }
    
    return builder.build();
  }

  /**
   * 清空图
   */
  clear(): this {
    this.nodes.clear();
    this.edges.clear();
    this.reverseEdges.clear();
    return this;
  }
}

// ============================
// 便捷函数
// ============================

/**
 * 创建依赖图构建器
 */
export function createTaskGraph(): TaskGraphBuilder {
  return new TaskGraphBuilder();
}

/**
 * 验证依赖图
 */
export function validateTaskGraph(graph: TaskGraph): { valid: boolean; error?: string } {
  try {
    const builder = new TaskGraphBuilder();
    
    // 重建图以验证
    for (const node of graph.nodes.values()) {
      builder.addNode(node);
    }
    
    if (builder.hasCircularDependency()) {
      const cycle = builder.getCircularDependencyPath();
      return { valid: false, error: `Circular dependency: ${cycle?.join(' -> ')}` };
    }
    
    // 验证拓扑排序
    builder.topologicalSort();
    
    return { valid: true };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 计算关键路径（最长路径）
 */
export function calculateCriticalPath(graph: TaskGraph): string[] {
  const distances = new Map<string, number>();
  const predecessors = new Map<string, string | null>();
  
  // 初始化
  for (const nodeId of graph.nodes.keys()) {
    distances.set(nodeId, 0);
    predecessors.set(nodeId, null);
  }
  
  // 拓扑排序
  const sorted: string[] = [];
  const inDegree = new Map<string, number>();
  
  for (const [id, node] of graph.nodes) {
    inDegree.set(id, node.dependencies.length);
  }
  
  const queue = Array.from(graph.nodes.keys()).filter(id => inDegree.get(id) === 0);
  
  while (queue.length > 0) {
    const nodeId = queue.shift()!;
    sorted.push(nodeId);
    
    const dependents = graph.reverseEdges.get(nodeId) || new Set();
    for (const dependent of dependents) {
      const newDegree = (inDegree.get(dependent) || 0) - 1;
      inDegree.set(dependent, newDegree);
      
      // 更新距离
      const newDist = (distances.get(nodeId) || 0) + 1;
      if (newDist > (distances.get(dependent) || 0)) {
        distances.set(dependent, newDist);
        predecessors.set(dependent, nodeId);
      }
      
      if (newDegree === 0) {
        queue.push(dependent);
      }
    }
  }
  
  // 找到最长路径的终点
  let maxDist = 0;
  let endNode: string | null = null;
  
  for (const [nodeId, dist] of distances) {
    if (dist > maxDist) {
      maxDist = dist;
      endNode = nodeId;
    }
  }
  
  // 回溯构建路径
  const path: string[] = [];
  let current = endNode;
  
  while (current) {
    path.unshift(current);
    current = predecessors.get(current) || null;
  }
  
  return path;
}

// ============================
// 导出
// ============================

export default TaskGraphBuilder;