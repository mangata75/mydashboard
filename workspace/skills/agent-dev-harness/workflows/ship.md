# Ship 工作流

> Ship 阶段的详细执行流程

---

## 流程图

```
/harness-ship
        │
        ▼
┌─────────────────────────────────────┐
│ Step 1: 验证前置条件                 │
│ harness-guard-plugin 检查            │
│ Verify 必须为 completed             │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 2: 准备发布                     │
│ - 更新版本号                         │
│ - 生成 CHANGELOG.md                  │
│ - 创建 Git tag                       │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 3: Gate S 检查                  │
│ scripts/gates/ship-gate.sh           │
└─────────────────────────────────────┘
        │
   ┌────┴────┐
   │         │
 PASS    BLOCKER
   │         │
   ▼         ▼
发布     等待用户审批
```

---

## 发布审批流程

### BLOCKER 1: 发布审批 (S-G04)

```
Gate S → BLOCKER
        │
        ▼
提示: "请确认发布:
  - 查看测试报告: .harness/TEST-REPORT.md
  - 查看变更日志: CHANGELOG.md"
        │
        ▼
用户确认: "发布吧"
        │
        ▼
update-state.sh confirm release
        │
        ▼
重新 Gate S 检查
```

### BLOCKER 2: Gateway 重启审批 (S-G05)

**⚠️ USER.md 红线规则**

```
如果发布需要重启 Gateway:
        │
        ▼
单独提示: "⚠️ 根据 USER.md 规则，Gateway 重启需要单独审批"
        │
        ▼
用户确认: "同意重启 Gateway"
        │
        ▼
update-state.sh confirm gateway
        │
        ▼
重新 Gate S 检查
```

---

## 发布执行

```
Gate S 通过
        │
        ▼
┌─────────────────────────────────────┐
│ 根据流程类型执行发布                  │
│                                     │
│ skill:                              │
│   clawhub publish                   │
│                                     │
│ plugin:                             │
│   cp -r dist/ extensions/          │
│   openclaw gateway restart          │
│                                     │
│ config:                             │
│   git push                          │
│   git push --tags                   │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ 归档项目                             │
│ .harness/archive/{project}.zip      │
└─────────────────────────────────────┘
        │
        ▼
更新状态为 completed
```

---

## 回滚方案

```
发布失败
        │
        ▼
检查 ROLLBACK.md
        │
        ▼
执行回滚步骤
        │
        ▼
/harness-rollback --phase verify
```

---

*Ship 阶段工作流*