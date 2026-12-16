# Verify 工作流

> Verify 阶段的详细执行流程

---

## 流程图

```
/harness-verify
        │
        ▼
┌─────────────────────────────────────┐
│ Step 1: 验证前置条件                 │
│ harness-guard-plugin 检查            │
│ Execute 必须为 completed             │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 2: 启动 Verifier Agent          │
│ sessions_spawn({                     │
│   task: "@agents/verifier.md\n...",  │
│   runtime: "subagent",               │
│   mode: "run"                        │
│ })                                   │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 3: 执行测试                     │
│ - 单元测试                           │
│ - 集成测试                           │
│ - 边界条件测试                       │
│ - 性能测试（可选）                   │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 4: 生成测试报告                 │
│ .harness/TEST-REPORT.md              │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 5: Gate V 检查                  │
│ scripts/gates/verify-gate.sh         │
└─────────────────────────────────────┘
        │
   ┌────┴────┐
   │         │
 PASS    BLOCKER
   │         │
   ▼         ▼
完成    等待用户验收
        "功能没问题"
```

---

## 测试执行顺序

```
1. 单元测试
   npm test
   │
   ▼
2. 集成测试
   npm run test:integration
   │
   ▼
3. 边界条件测试
   - 空值输入
   - 极值输入
   - 异常格式
   │
   ▼
4. 性能测试（可选）
   npm run test:perf
```

---

## 用户验收流程

```
Gate V → BLOCKER (V-G06)
        │
        ▼
提示: "请查看测试报告: .harness/TEST-REPORT.md"
        │
        ▼
用户确认: "功能没问题，可以发布"
        │
        ▼
update-state.sh confirm acceptance
        │
        ▼
重新 Gate V 检查 → PASS
        │
        ▼
更新状态为 completed
```

---

*Verify 阶段工作流*