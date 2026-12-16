---
name: harness-execute
description: 启动 Execute 阶段 - 代码实现
argument-hint: "[--wave <N>] [--task <T-XXX>]"
---

# Execute 阶段

启动代码实现阶段。

## 执行流程

```
1. 验证前置条件
   └── harness-guard-plugin 检查 Plan 是否 completed

2. 读取任务清单
   └── .harness/TASKS.md → 解析任务和依赖

3. 计算 Wave
   └── 自动计算依赖关系，分批执行

4. 并行执行 Wave
   └── sessions_spawn({ task: "@agents/executor.md ...", runtime: "subagent" })

5. 检查失败率
   ├── 失败率 > 50% → 暂停，报告问题
   └── 失败率 <= 50% → 继续下一 Wave

6. 执行 Gate E 检查
   └── scripts/gates/execute-gate.sh

7. 处理 Gate 结果
   ├── PASS → 更新状态为 completed
   ├── FAIL → 提示错误，等待修复
   └── BLOCKER → 设置阻塞，等待用户处理
```

## 使用示例

```
# 正常执行所有 Wave
/harness-execute

# 从指定 Wave 开始
/harness-execute --wave 2

# 只执行指定任务
/harness-execute --task T-003
```

## Wave 并行机制

```
Wave 1: T-001, T-002 (无依赖，并行)
    ↓
Wave 2: T-003, T-004 (依赖 Wave 1，并行)
    ↓
Wave 3: T-005 (依赖 Wave 2)
```

## 失败处理

| 失败类型 | 处理方式 |
|----------|----------|
| 单任务失败 | 标记状态，检查失败率 |
| Wave 失败率高 | 暂停执行，报告问题 |
| Gate E FAIL | 阻断，等待修复后重试 |
| Gate E BLOCKER | 阻塞，等待用户处理敏感信息 |

## 产物文件

| 文件 | 用途 |
|------|------|
| src/**/*.ts | 源代码 |
| tests/**/*.test.ts | 单元测试 |
| .harness/HARNESS-STATE.md | 更新状态 |

---

@./workflows/execute.md