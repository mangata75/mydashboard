---
name: harness-plan
description: 启动 Plan 阶段 - 需求分析和架构设计
argument-hint: "<需求描述> [--type skill|plugin|config]"
---

# Plan 阶段

启动需求分析和架构设计阶段。

## 执行流程

```
1. 初始化状态文件
   └── scripts/init-state.sh <project_name> <flow_type>

2. 启动 Planner Agent
   └── sessions_spawn({ task: "@agents/planner.md ...", runtime: "subagent" })

3. 等待 Agent 完成
   └── 生成 REQUIREMENTS.md, DESIGN.md, TASKS.md

4. 执行 Gate P 检查
   └── scripts/gates/plan-gate.sh

5. 处理 Gate 结果
   ├── PASS → 更新状态为 completed
   ├── FAIL → 提示错误，等待修复
   └── BLOCKER → 设置阻塞，等待用户确认
```

## 使用示例

```
/harness-plan 实现用户登录功能，支持微信和手机号登录

/harness-plan 创建一个 Obsidian vault 搜索 skill --type skill
```

## 用户确认流程

当 Gate P 检查到 BLOCKER（P-G07）时：

1. 提示用户查看设计文档
2. 用户确认后回复: "设计没问题，继续实现"
3. 执行 `./scripts/update-state.sh confirm design`
4. 重新执行 Gate P 检查

## 产物文件

| 文件 | 用途 |
|------|------|
| docs/REQUIREMENTS.md | 需求文档 |
| docs/DESIGN.md | 技术设计 |
| .harness/TASKS.md | 任务清单 |
| .harness/HARNESS-STATE.md | 状态文件 |

---

@./workflows/plan.md
