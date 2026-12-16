# Gate 检查规范

> 版本: 2.0
> 定义各阶段 Gate 检查项和标准

---

## Gate 检查分级

| 级别 | 说明 | 阻断性 | 处理 |
|------|------|--------|------|
| **ERROR** | 必须通过 | 阻断 | 必须修复才能继续 |
| **WARN** | 建议通过 | 不阻断 | 提示警告，记录日志 |
| **BLOCKER** | 必须用户确认 | 阻断 | 等待用户显式确认 |

---

## Gate P 检查项（Plan 阶段）

| ID | 检查项 | 级别 | 验证方式 |
|----|--------|------|----------|
| P-G01 | REQUIREMENTS.md 存在 | ERROR | `[ -f docs/REQUIREMENTS.md ]` |
| P-G02 | 需求包含用户故事 | ERROR | `grep "用户故事"` |
| P-G03 | DESIGN.md 完整 | WARN | 检查架构和依赖 |
| P-G04 | TASKS.md 有任务 | ERROR | `grep -c "^### T-"` |
| P-G05 | 无循环依赖 | ERROR | 图检测 |
| P-G06 | 决策记录存在 | WARN | `ls decisions/*.md` |
| **P-G07** | **用户确认设计** | **BLOCKER** | `grep "design_confirmed: true"` |

---

## Gate E 检查项（Execute 阶段）

| ID | 检查项 | 级别 | 验证方式 |
|----|--------|------|----------|
| E-G01 | 源代码存在 | ERROR | `ls src/**/*.ts` |
| E-G02 | Lint 检查通过 | ERROR | `npm run lint` |
| E-G03 | 单元测试存在 | WARN | `ls tests/**/*.test.ts` |
| **E-G04** | **无敏感信息** | **BLOCKER** | `grep -r "password\|secret"` |
| E-G05 | 无遗留 TODO | WARN | `grep -c "TODO"` |
| E-G06 | 任务完成率 >= 80% | WARN | 状态文件统计 |
| E-G07 | Git commit 完成 | WARN | `git diff --quiet` |

---

## Gate V 检查项（Verify 阶段）

| ID | 检查项 | 级别 | 验证方式 |
|----|--------|------|----------|
| V-G01 | TEST-REPORT.md 存在 | ERROR | `[ -f .harness/TEST-REPORT.md ]` |
| V-G02 | 无失败测试 | ERROR | `grep "失败.*0"` |
| V-G03 | 边界条件覆盖 | WARN | `grep "边界"` |
| V-G04 | 回归测试通过 | ERROR | `npm run test:regression` |
| V-G05 | 覆盖率 >= 80% | WARN | 报告解析 |
| **V-G06** | **用户验收确认** | **BLOCKER** | `grep "user_acceptance: true"` |

---

## Gate S 检查项（Ship 阶段）

| ID | 检查项 | 级别 | 验证方式 |
|----|--------|------|----------|
| S-G01 | 版本号语义化 | WARN | 正则匹配 |
| S-G02 | CHANGELOG 更新 | WARN | `grep "$VERSION"` |
| S-G03 | 所有阶段完成 | ERROR | 状态文件检查 |
| **S-G04** | **发布审批** | **BLOCKER** | `grep "release_approved: true"` |
| **S-G05** | **Gateway 重启审批** | **BLOCKER** | `grep "gateway_restart_approved: true"` |
| S-G06 | 回滚方案准备 | WARN | `[ -f ROLLBACK.md ]` |
| S-G07 | Git tag 创建 | WARN | `git tag | grep v$VERSION` |

---

## BLOCKER 处理流程

```
Gate 检查 → BLOCKER
        │
        ▼
设置阻塞状态
    - blocked: true
    - blocked_reason: 原因描述
    - user_action_required: true
        │
        ▼
返回提示消息
    - 说明阻塞原因
    - 告知用户需要确认
    - 提供确认指令示例
        │
        ▼
用户确认
    - 回复指定指令
    - 更新状态文件
    - 清除阻塞状态
        │
        ▼
重新执行 Gate
    - 检查用户确认已记录
    - 通过 BLOCKER 检查项
    - 继续流程
```

---

## 错误码定义

| 退出码 | 说明 |
|--------|------|
| 0 | Gate 通过 |
| 1 | 有 ERROR 级检查失败 |
| 2 | 有 BLOCKER 级检查需要用户确认 |

---

*Gate 检查机制: P0-01*