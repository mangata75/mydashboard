# 多 Agent 融合方案设计

> 基于 Hermes Agent + Claude Code 源码分析，设计 OpenClaw 多 Agent 架构

## 一、融合目标

| 来源 | 特性 | 价值 |
|------|------|------|
| **Claude Code** | 抢跑并发 | 节省 16-33% 时间 |
| **Claude Code** | Fork 缓存共享 | 节省 90% token 成本 |
| **Claude Code** | 三层 AbortController | 精细错误控制 |
| **Claude Code** | isConcurrencySafe() | 动态并发判定 |
| **Hermes** | 心跳机制 | 防止长任务超时 |
| **Hermes** | iteration_budget | 迭代次数控制 |
| **Hermes** | ThreadPoolExecutor | 线程池管理 |
| **Hermes** | 结构化错误返回 | 结果聚合清晰 |

---

## 二、架构设计

### 2.1 整体架构

```
┌─────────────────────────────────────────────────────────────────────┐
│                      Coordinator Agent                               │
│  ┌───────────────────────────────────────────────────────────────┐ │
│  │  权限: 只有 spawn_agent / aggregate_results / send_message     │ │
│  │  特性: Fork 缓存继承（共享 Prompt Cache 前缀）                   │ │
│  └───────────────────────────────────────────────────────────────┘ │
│                                │                                     │
│                    ┌───────────┴───────────┐                         │
│                    ▼                       ▼                         │
│  ┌─────────────────────────────────────────────────────────────────┐│
│  │              StreamingToolExecutor (抢跑并发)                    ││
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐             ││
│  │  │ 并行批次 A   │  │ 并行批次 B   │  │ 串行批次 C   │             ││
│  │  │ (Read/Grep) │  │ (Web/Agent) │  │ (Bash/Write)│             ││
│  │  └─────────────┘  └─────────────┘  └─────────────┘             ││
│  └─────────────────────────────────────────────────────────────────┘│
│                                │                                     │
│                    ┌───────────┴───────────┐                         │
│                    ▼                       ▼                         │
│  ┌─────────────────────────────────────────────────────────────────┐│
│  │                   Worker Agent Pool                               ││
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        ││
│  │  │ Worker 1 │  │ Worker 2 │  │ Worker 3 │  │ Worker N │        ││
│  │  │ 独立上下文│  │ 独立上下文│  │ 独立上下文│  │ 独立上下文│        ││
│  │  │ 心跳线程  │  │ 心跳线程  │  │ 心跳线程  │  │ 心跳线程  │        ││
│  │  │ iteration │  │ iteration │  │ iteration │  │ iteration │        ││
│  │  │ _budget  │  │ _budget  │  │ _budget  │  │ _budget  │        ││
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘        ││
│  │                                                                  ││
│  │  ThreadPoolExecutor(max_workers=5)                              ││
│  └─────────────────────────────────────────────────────────────────┘│
│                                                                    ││
│  ┌─────────────────────────────────────────────────────────────────┐│
│  │                    AbortController 三层架构                       ││
│  │  Query Abort ─→ Sibling Abort ─→ Tool Abort                      ││
│  │  (用户取消)      (Bash 级联)       (单个工具)                       ││
│  └─────────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────────┘
```

### 2.2 核心模块

| 模块 | 职责 | 来源 |
|------|------|------|
| **TaskDecomposer** | 任务拆分 DAG | 新增 |
| **StreamingExecutor** | 抢跑并发执行 | Claude Code |
| **WorkerPool** | 子 Agent 管理 | Hermes |
| **HeartbeatMonitor** | 心跳监控 | Hermes |
| **IterationBudget** | 迭代次数控制 | Hermes |
| **ResultAggregator** | 结果聚合 | Hermes |
| **CacheInheritor** | Fork 缓存继承 | Claude Code |
| **ConcurrencyChecker** | 动态并发判定 | Claude Code |

---

## 三、核心机制设计

### 3.1 抢跑并发 (Speculative Execution)

```typescript
interface StreamingToolExecutor {
  // API 流式响应期间立即执行工具
  async *executeWhileStreaming(
    apiStream: AsyncGenerator<ChatCompletionChunk>,
    toolCalls: PendingToolCall[]
  ): AsyncGenerator<ToolResult> {
    
    // 1. 分区：并行 vs 串行
    const { parallel, serial } = this.partitionByConcurrency(toolCalls);
    
    // 2. 并行批次立即执行（不等 API 流结束）
    const parallelResults = await Promise.all(
      parallel.map(call => this.executeTool(call))
    );
    
    // 3. 缓冲结果，按原始顺序产出
    yield* this.bufferAndSort(parallelResults);
    
    // 4. 串行批次等待前序完成
    for (const call of serial) {
      yield await this.executeTool(call);
    }
  }
  
  // 动态判定是否可并发
  partitionByConcurrency(calls: ToolCall[]): { parallel: ToolCall[], serial: ToolCall[] } {
    const parallel: ToolCall[] = [];
    const serial: ToolCall[] = [];
    
    for (const call of calls) {
      // 调用工具的 isConcurrencySafe() 方法
      const safe = this.registry.getTool(call.name)?.isConcurrencySafe(call.args);
      if (safe) {
        parallel.push(call);
      } else {
        serial.push(call);
      }
    }
    
    return { parallel, serial };
  }
}
```

### 3.2 Fork 缓存继承

```typescript
interface CacheInheritor {
  // 构建子 Agent 消息历史，保持缓存前缀
  buildForkMessages(parentHistory: Message[]): Message[] {
    // 关键：保持前缀不变，共享 Prompt Cache
    return [
      ...parentHistory.slice(0, -1),  // 共享前缀（90% 缓存命中）
      {
        role: 'user',
        content: this.buildForkPrompt()  // 新增 Fork 指令
      }
    ];
  }
  
  // Fork 指令模板
  buildForkPrompt(): string {
    return `
<fork-context>
You are a forked subagent. Your parent agent has delegated this task to you.
- You have access to the same tools (except delegate_task)
- Your context is isolated - explore independently
- Report conclusions via <task-notification> when done
</fork-context>

Task: {task_description}
    `.trim();
  }
}
```

### 3.3 心跳机制

```python
# Python 实现（参考 Hermes）
class HeartbeatMonitor:
    HEARTBEAT_INTERVAL = 30  # 秒
    MAX_MISSED_HEARTBEATS = 3
    
    def __init__(self, parent_agent):
        self.parent = parent_agent
        self._stop_event = threading.Event()
        self._thread = threading.Thread(target=self._heartbeat_loop, daemon=True)
    
    def _heartbeat_loop(self):
        while not self._stop_event.wait(self.HEARTBEAT_INTERVAL):
            # 1. 拉取子 Agent 活动状态
            child_summary = self.child.get_activity_summary()
            
            # 2. 更新父 Agent 活动时间戳
            touch = getattr(self.parent, '_touch_activity', None)
            if touch:
                touch(f"subagent running {child_summary['current_tool']}")
    
    def start(self):
        self._thread.start()
    
    def stop(self):
        self._stop_event.set()
        self._thread.join(timeout=5)
```

### 3.4 三层 AbortController

```typescript
interface AbortController三层架构 {
  // 第一层：Query 级别（用户取消）
  queryController: AbortController;
  
  // 第二层：Sibling 级别（Bash 错误级联）
  siblingController: AbortController;
  
  // 第三层：Tool 级别（单个工具）
  toolControllers: Map<ToolCallId, AbortController>;
  
  // 链接关系
  setupChaining(): void {
    // Query 中断 → 级联到所有
    this.queryController.signal.addEventListener('abort', () => {
      this.siblingController.abort('query_cancelled');
    });
    
    // Sibling 中断 → 级联到并行工具
    this.siblingController.signal.addEventListener('abort', () => {
      for (const ctrl of this.toolControllers.values()) {
        ctrl.abort('sibling_cancelled');
      }
    });
  }
  
  // Bash 错误级联
  handleBashError(toolResult: ToolResult): void {
    if (toolResult.isError && toolResult.toolName === 'Bash') {
      // 只有 Bash 错误触发 sibling 级联
      this.siblingController.abort('bash_error_cascade');
    }
  }
}
```

### 3.5 isConcurrencySafe() 动态判定

```typescript
// 工具接口
interface Tool {
  name: string;
  handler: (args: any) => Promise<string>;
  
  // 动态判定：根据调用参数判断是否可并发
  isConcurrencySafe?(args: ToolArgs): boolean;
}

// Bash 工具的动态判定实现
class BashTool implements Tool {
  name = 'Bash';
  
  isConcurrencySafe(args: { command: string }): boolean {
    // 分析命令字符串
    const readOnlyPatterns = [
      /^ls\b/,
      /^cat\b/,
      /^grep\b/,
      /^find\b/,
      /^git status\b/,
      /^git log\b/,
    ];
    
    // 只有纯读操作才安全
    return readOnlyPatterns.some(p => p.test(args.command.trim()));
  }
}

// 默认判定（工具未实现时）
function defaultIsConcurrencySafe(toolName: string): boolean {
  // 静态白名单
  const SAFE_TOOLS = new Set([
    'read_file', 'search_files', 'web_search',
    'web_fetch', 'session_search', 'list_directory'
  ]);
  
  const NEVER_SAFE = new Set([
    'write_file', 'execute_code', 'bash', 'clarify'
  ]);
  
  if (SAFE_TOOLS.has(toolName)) return true;
  if (NEVER_SAFE.has(toolName)) return false;
  return false;  // 保守默认
}
```

---

## 四、兼容性设计

### 4.1 与 OpenClaw sessions_spawn 兼容

```typescript
// 扩展现有 sessions_spawn 接口
interface SpawnOptions {
  task: string;
  runtime: 'subagent' | 'acp';
  mode: 'run' | 'session';
  
  // 新增：批量模式
  tasks?: Array<{
    task: string;
    context?: string;
    toolsets?: string[];
  }>;
  
  // 新增：并发控制
  concurrency?: {
    maxWorkers?: number;        // 最大并行数，默认 5
    speculative?: boolean;      // 抢跑执行，默认 true
    abortOnBashError?: boolean; // Bash 错误级联，默认 true
  };
  
  // 新增：缓存继承
  cache?: {
    inheritFrom?: string;       // 继承指定 session 的缓存
    sharePrefix?: boolean;      // 共享前缀，默认 true
  };
}

// 使用示例
sessions_spawn({
  task: "分析系统状态",
  tasks: [
    { task: "检查内存" },
    { task: "检查磁盘" },
    { task: "检查进程" }
  ],
  concurrency: {
    maxWorkers: 3,
    speculative: true
  },
  cache: {
    sharePrefix: true
  }
});
```

### 4.2 与 memory-tdai 插件兼容

```typescript
interface MemoryTdaiIntegration {
  // 子 Agent 记忆隔离
  skipMemoryCapture: boolean;  // 子 Agent 不写入记忆
  skipContextFiles: boolean;   // 不继承上下文文件
  
  // 但可以查询父 Agent 的记忆
  recallFromParent: (query: string) => Promise<MemoryResult[]>;
}
```

### 4.3 与 Hermes Gateway 兼容

```typescript
interface HermesGatewayIntegration {
  // 心跳机制对接
  touchActivity: (description: string) => void;
  
  // 进度回调
  progressCallback: (event: ProgressEvent) => void;
  
  // 流式输出桥接
  streamConsumer: GatewayStreamConsumer;
}
```

---

## 五、实现步骤

### Phase 1: 基础并发（1 周）

| 任务 | 文件 | 说明 |
|------|------|------|
| 抢跑并发执行器 | `streaming-executor.ts` | 核心 |
| 工具并发判定 | `concurrency-checker.ts` | isConcurrencySafe |
| 结果缓冲排序 | `result-buffer.ts` | 顺序保持 |

### Phase 2: 缓存优化（1 周）

| 任务 | 文件 | 说明 |
|------|------|------|
| Fork 缓存继承 | `cache-inheritor.ts` | 共享前缀 |
| 任务通知格式 | `task-notification.ts` | XML 格式 |

### Phase 3: 错误控制（1 周）

| 任务 | 文件 | 说明 |
|------|------|------|
| AbortController 三层 | `abort-controller.ts` | 级联机制 |
| 心跳监控 | `heartbeat-monitor.ts` | 防止超时 |

### Phase 4: 集成测试（1 周）

| 任务 | 说明 |
|------|------|
| 批量任务测试 | 3+ 子 Agent 并行 |
| 错误恢复测试 | Bash 级联、Worker 失败 |
| 缓存验证 | Token 成本对比 |
| 兼容性测试 | memory-tdai、Hermes |

---

## 六、性能预期

| 指标 | 当前 | 优化后 | 提升 |
|------|------|--------|------|
| 多任务执行时间 | 100% | 70% | -30% |
| Token 成本 | 100% | 50% | -50% |
| 长任务存活率 | 80% | 99% | +19% |
| 错误恢复成功率 | 60% | 90% | +30% |

---

## 七、风险与缓解

| 风险 | 影响 | 缓解措施 |
|------|------|---------|
| Fork 缓存不一致 | 结果错误 | 缓存版本号校验 |
| 并发竞态 | 数据损坏 | 工具黑名单 + 动态判定 |
| 心跳失效 | 任务中断 | 三次心跳容错 |
| Abort 级联失控 | 过度取消 | 仅 Bash 触发 |

---

## 八、参考

- Hermes Agent: `/root/hermes-agent-main/`
- Claude Code 分析: `/root/projects/claude-code-analysis/claude-code-subagent-analysis.md`
- OpenClaw 文档: `/root/.openclaw/workspace/docs/`