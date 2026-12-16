# Wave 并行算法

> 自动计算任务依赖关系，实现并行执行

---

## 算法原理

### 依赖图构建

```
任务清单 (TASKS.md)
        │
        ▼
┌─────────────────────┐
│ 解析每个任务的依赖   │
│ T-001: [DEPENDS: none] │
│ T-002: [DEPENDS: none] │
│ T-003: [DEPENDS: T-001, T-002] │
│ T-004: [DEPENDS: T-001] │
│ T-005: [DEPENDS: T-003, T-004] │
└─────────────────────┘
        │
        ▼
依赖图 (DAG)
    T-001 ──┬── T-003 ──┬── T-005
            │           │
    T-002 ──┘           │
                        │
    T-001 ──── T-004 ───┘
```

### Wave 计算

```typescript
function computeWaves(tasks: Task[]): Wave[] {
  const waves: Wave[] = [];
  const completed = new Set<string>();
  
  while (completed.size < tasks.length) {
    // 找出所有依赖已满足的任务
    const wave = tasks.filter(t => 
      !completed.has(t.id) &&
      t.dependencies.every(d => completed.has(d))
    );
    
    if (wave.length === 0) {
      throw new Error('存在循环依赖');
    }
    
    waves.push({ tasks: wave });
    wave.forEach(t => completed.add(t.id));
  }
  
  return waves;
}
```

---

## 执行流程

```
Wave 1 (并行)
┌─────────────────────────────────────┐
│ sessions_spawn(T-001) │ sessions_spawn(T-002) │
└─────────────────────────────────────┘
            │
            ▼ Promise.all([...])
┌─────────────────────────────────────┐
│ 检查结果                             │
│ - 失败率 > 50%: 暂停，报告问题        │
│ - 失败率 <= 50%: 继续 Wave 2         │
└─────────────────────────────────────┘
            │
            ▼
Wave 2 (并行)
┌─────────────────────────────────────┐
│ sessions_spawn(T-003) │ sessions_spawn(T-004) │
└─────────────────────────────────────┘
            │
            ▼
Wave 3 (串行)
┌─────────────────────────────────────┐
│ sessions_spawn(T-005)               │
└─────────────────────────────────────┘
```

---

## 循环依赖检测

```typescript
function detectCycle(tasks: Task[]): string[] | null {
  const visited = new Set<string>();
  const stack = new Set<string>();
  
  function dfs(taskId: string): string[] | null {
    if (stack.has(taskId)) {
      return [taskId]; // 发现循环
    }
    if (visited.has(taskId)) {
      return null;
    }
    
    visited.add(taskId);
    stack.add(taskId);
    
    const task = tasks.find(t => t.id === taskId);
    for (const dep of task.dependencies) {
      const cycle = dfs(dep);
      if (cycle) {
        return [taskId, ...cycle];
      }
    }
    
    stack.delete(taskId);
    return null;
  }
  
  for (const task of tasks) {
    const cycle = dfs(task.id);
    if (cycle) {
      return cycle;
    }
  }
  
  return null;
}
```

---

## 失败率计算

```
失败率 = 失败任务数 / Wave 任务总数

示例:
Wave 1: T-001, T-002, T-003
结果: T-001 ✓, T-002 ✗, T-003 ✓

失败率 = 1 / 3 = 33%

判断:
- 33% <= 50% → 继续 Wave 2
```

---

## 并行控制

| 参数 | 默认值 | 说明 |
|------|--------|------|
| maxParallel | 5 | 最大并行任务数 |
| timeoutMinutes | 30 | 单任务超时 |
| failureThreshold | 0.5 | 失败率阈值 |

---

*Wave 并行机制: P0-07*