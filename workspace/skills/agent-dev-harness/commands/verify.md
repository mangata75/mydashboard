---
name: harness-verify
description: 启动 Verify 阶段 - 测试验证
argument-hint: "[--suite unit|integration|all]"
---

# Verify 阶段

启动测试验证阶段。

## 执行流程

```
1. 验证前置条件
   └── harness-guard-plugin 检查 Execute 是否 completed

2. 启动 Verifier Agent
   └── sessions_spawn({ task: "@agents/verifier.md ...", runtime: "subagent" })

3. 执行测试
   ├── 单元测试
   ├── 集成测试
   ├── 边界条件测试
   └── 性能测试（可选）

4. 生成测试报告
   └── .harness/TEST-REPORT.md

5. 执行 Gate V 检查
   └── scripts/gates/verify-gate.sh

6. 处理 Gate 结果
   ├── PASS → 更新状态为 completed
   ├── FAIL → 提示错误，等待修复
   └── BLOCKER → 设置阻塞，等待用户验收确认
```

## 使用示例

```
# 执行所有测试
/harness-verify

# 只执行单元测试
/harness-verify --suite unit

# 只执行集成测试
/harness-verify --suite integration
```

## 测试类型

| 测试类型 | 覆盖范围 | 要求 |
|----------|----------|------|
| 单元测试 | 函数/模块 | 必须 |
| 集成测试 | 模块间交互 | 必须 |
| 边界条件 | 异常输入 | 建议 |
| 性能测试 | 响应时间/并发 | 可选 |

## Gate V 检查项

| ID | 检查项 | 级别 |
|----|--------|------|
| V-G01 | 测试报告存在 | ERROR |
| V-G02 | 无失败测试 | ERROR |
| V-G03 | 边界条件覆盖 | WARN |
| V-G04 | 回归测试通过 | ERROR |
| V-G05 | 覆盖率 >= 80% | WARN |
| V-G06 | 用户验收确认 | **BLOCKER** |

## 用户验收流程

当 Gate V 检查到 BLOCKER（V-G06）时：

1. 提示用户查看测试报告
2. 用户确认后回复: "功能没问题，可以发布"
3. 执行 `./scripts/update-state.sh confirm acceptance`
4. 重新执行 Gate V 检查

## 产物文件

| 文件 | 用途 |
|------|------|
| .harness/TEST-REPORT.md | 测试报告 |
| .harness/HARNESS-STATE.md | 更新状态 |

---

@./workflows/verify.md