---
name: agent-dev-harness
description: Agent 开发 Harness - 从需求到发布的完整工作流管控框架
version: 2.0.0
license: MIT
---

# Agent Dev Harness

> 版本: 2.0  
> 基于 GSD 机制 + OpenClaw 适配  

---

## 核心理念

**约束驱动开发**：通过强制阶段门禁、状态文件控制和用户确认机制，确保 AI Agent 按规范流程完成开发任务。

---

## 重要说明

### Harness 是流程控制 Skill

**本 Skill 是流程控制框架**，不是最终产物。

**可以开发的项目类型**：

| 项目类型 | 说明 | 规范参考 |
|---------|------|---------|
| skill | OpenClaw Skill（命令、Agent、工作流） | `references/skill-spec.md` |
| plugin | OpenClaw Plugin（Hook、拦截、注入） | `references/plugin-spec.md` |
| config | 配置文件（环境变量、系统配置） | 内置规范 |

---

## 核心流程

```
Plan → Execute → Verify → Ship
```

| 阶段 | 命令 | 功能 | 输出 |
|------|------|------|------|
| Plan | `/harness-plan` | 需求分析、架构设计 | REQUIREMENTS.md, DESIGN.md, TASKS.md |
| Execute | `/harness-execute` | 代码实现、单元测试 | 源代码, 单元测试 |
| Verify | `/harness-verify` | 集成测试、性能测试 | TEST-REPORT.md |
| Ship | `/harness-ship` | 部署发布、变更记录 | CHANGELOG.md |

---

## 触发命令

- `/harness-plan <需求描述>` - 启动 Plan 阶段
- `/harness-execute` - 启动 Execute 阶段
- `/harness-verify` - 启动 Verify 阶段
- `/harness-ship` - 启动 Ship 阶段
- `/harness-status` - 查看当前状态
- `/harness-rollback [--phase <阶段>]` - 回滚到指定阶段
- `/harness-decisions` - 查看决策记录

---

## 核心机制

### 1. 阶段门禁 (Gate)

每个阶段结束执行 Gate 检查：

- **ERROR**: 必须通过，否则阻断
- **WARN**: 建议通过，不阻断但记录
- **BLOCKER**: 必须用户显式确认

### 2. 状态文件

所有状态保存在 `.harness/HARNESS-STATE.md`：

```yaml
## 当前状态
- current_phase: plan | execute | verify | ship
- phase_status: pending | in_progress | completed | failed | blocked

## 阻塞信息
- blocked: true | false
- blocked_reason: "原因"
- user_action_required: true | false
```

### 3. 子 Agent

通过 `sessions_spawn` 启动独立上下文窗口的子 Agent：

- **Planner Agent**: 需求分析和架构设计
- **Executor Agent**: 代码实现
- **Verifier Agent**: 测试验证

### 4. Wave 并行

无依赖任务并行执行，自动计算依赖关系。

---

## 使用示例

```bash
# 1. 启动新项目
/harness-plan 实现用户登录功能，支持微信和手机号登录

# 2. 查看状态
/harness-status

# 3. 用户确认设计后，执行实现
/harness-execute

# 4. 测试验证
/harness-verify

# 5. 发布
/harness-ship
```

---

## 文件结构

```
skills/agent-dev-harness/
├── SKILL.md                    # 主入口（本文件）
├── commands/                   # 命令定义
│   ├── plan.md
│   ├── execute.md
│   ├── verify.md
│   ├── ship.md
│   ├── status.md
│   ├── rollback.md
│   └── decisions.md
├── agents/                     # Agent 定义
│   ├── planner.md
│   ├── executor.md
│   ├── verifier.md
│   ├── reviewer.md
│   └── fixer.md
├── workflows/                  # 工作流定义
│   ├── plan.md
│   ├── execute.md
│   ├── verify.md
│   └── ship.md
├── templates/                  # 输出模板
│   ├── HARNESS-STATE.md
│   ├── REQUIREMENTS.md
│   ├── DESIGN.md
│   ├── TASKS.md
│   ├── TEST-REPORT.md
│   ├── DECISION.md
│   └── ROLLBACK-LOG.md
├── scripts/                    # 辅助脚本
│   ├── gates/
│   │   ├── plan-gate.sh
│   │   ├── execute-gate.sh
│   │   ├── verify-gate.sh
│   │   └── ship-gate.sh
│   ├── init-state.sh
│   ├── update-state.sh
│   ├── state-sync.sh
│   └── rollback.sh
└── references/                 # 参考文档
    ├── gate-checks.md
    ├── decision-format.md
    ├── error-messages.md
    └── wave-algorithm.md
```

---

## 约束规则

### USER.md 红线

根据 USER.md 配置，Gateway 重启需要单独审批：

```yaml
# Ship 阶段 Gate S 检查
S-G05: Gateway 重启审批 (BLOCKER)
  - 如果发布需要重启 Gateway
  - 必须用户显式确认
  - 回复: "同意重启 Gateway"
```

### 配置变更验证

根据 AGENTS.md 规则，任何配置变更后必须验证：

```bash
# 添加 cron 任务后
crontab -l | grep "harness"

# 更新状态文件后
cat .harness/HARNESS-STATE.md | grep "current_phase"
```

---

## 参考资料

- 完整设计文档: `docs/HARNESS-FULL-DESIGN.md`
- 流程图: `docs/HARNESS-FLOW-DIAGRAM.md`
- Gate 检查规范: `references/gate-checks.md`
