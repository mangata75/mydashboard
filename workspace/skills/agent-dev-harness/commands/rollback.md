---
name: harness-rollback
description: 回滚到指定阶段
argument-hint: "[--phase <plan|execute|verify|ship>]"
---

# 回滚命令

回滚到指定的阶段或检查点。

## 执行流程

```
1. 检查当前状态
   └── 确认有可回滚的检查点

2. 确定回滚目标
   ├── 用户指定阶段
   └── 默认回滚到上一阶段

3. 执行回滚操作
   ├── 恢复状态文件
   ├── 撤销文件变更（Git）
   └── 记录回滚日志

4. 更新状态
   └── 更新 HARNESS-STATE.md
```

## 使用示例

```
# 回滚到上一阶段
/harness-rollback

# 回滚到指定阶段
/harness-rollback --phase plan

# 回滚到指定检查点
/harness-rollback --checkpoint cp-plan-20260511-093000.md
```

## 回滚策略

| 目标阶段 | 操作 |
|----------|------|
| plan | 恢复状态，撤销所有代码变更 |
| execute | 恢复状态，保留设计文档 |
| verify | 恢复状态，保留代码和测试 |

## 注意事项

⚠️ 回滚操作会撤销变更，请谨慎使用

- 确认当前状态已保存
- 理解回滚的影响范围
- 重大回滚建议先提交当前进度

## 日志记录

每次回滚都会生成日志:

```
.harness/ROLLBACK-LOG.md
```

---

*回滚机制: P1-01*