---
name: harness-status
description: 查看当前 Harness 流程状态
---

# 状态查询

查看当前 Harness 流程状态。

## 执行流程

```
1. 检查状态文件是否存在
   └── .harness/HARNESS-STATE.md

2. 解析并显示状态
   ├── 当前阶段
   ├── 阶段状态
   ├── 当前 Wave
   ├── 是否阻塞
   └── 用户确认状态

3. 显示任务进度
   └── 如果在 Execute 阶段
```

## 输出示例

```
📊 Harness 状态

项目: user-login
流程: skill

当前阶段: execute
状态: in_progress

Wave 进度:
  Wave 1: ✅ completed (T-001, T-002)
  Wave 2: 🔄 running (T-003, T-004)
  Wave 3: ⏳ pending (T-005)

阶段历史:
  Plan: ✅ completed
  Execute: 🔄 in_progress
  Verify: ⏳ pending
  Ship: ⏳ pending

阻塞状态: 无

用户确认:
  设计确认: ✅ 已确认 (2026-05-11 09:30)
  功能验收: ⏳ 待确认
  发布审批: ⏳ 待确认
```

## 使用场景

- 查看当前进度
- 确认是否阻塞
- 检查用户确认状态
- 了解任务完成率

---

*状态查询机制: P1-03*