# Execute 工作流

> Execute 阶段的详细执行流程（含 Wave 并行）

---

## 流程图

```
/harness-execute
        │
        ▼
┌─────────────────────────────────────┐
│ Step 1: 验证前置条件                 │
│ harness-guard-plugin 检查            │
│ Plan 必须为 completed                │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 2: 读取任务清单                 │
│ .harness/TASKS.md                   │
│ 解析任务和依赖关系                    │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 3: 计算 Wave                   │
│ 自动计算依赖关系                     │
│ 分批执行                             │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 4: Wave 1 并行执行              │
│ sessions_spawn × N (并行)           │
│ Promise.all([...])                  │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 5: 检查失败率                   │
│ 失败率 > 50%: 暂停                  │
│ 失败率 <= 50%: 继续                 │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 6: Wave 2, 3, ... 执行         │
│ 重复 Step 4-5                       │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 7: Gate E 检查                  │
│ scripts/gates/execute-gate.sh       │
└─────────────────────────────────────┘
        │
   ┌────┴────┐
   │         │
 PASS    BLOCKER
   │         │
   ▼         ▼
完成    处理敏感信息
```

---

## Wave 执行逻辑

```javascript
async function executeWaves() {
  const tasks = parseTasks('.harness/TASKS.md');
  const waves = computeWaves(tasks);
  
  for (let i = 0; i < waves.length; i++) {
    const wave = waves[i];
    
    // 更新状态
    updateState('wave', i + 1, 'running');
    
    // 并行执行
    const results = await Promise.all(
      wave.tasks.map(t => 
        sessions_spawn({
          task: buildExecutorPrompt(t),
          runtime: 'subagent',
          mode: 'run'
        })
      )
    );
    
    // 检查失败率
    const failed = results.filter(r => r.status === 'failed');
    const failureRate = failed.length / wave.tasks.length;
    
    if (failureRate > 0.5) {
      console.log('失败率过高，暂停执行');
      break;
    }
    
    // 更新 Wave 状态
    updateState('wave', i + 1, 'completed');
  }
}
```

---

## 失败处理

| 情况 | 处理 |
|------|------|
| 单任务失败 | 标记状态，继续 |
| 失败率 > 50% | 暂停，报告问题 |
| Gate E FAIL | 阻断，修复后重试 |
| Gate E BLOCKER | 阻塞，处理敏感信息 |

---

*Execute 阶段工作流*