# Plan 工作流

> Plan 阶段的详细执行流程

---

## 流程图

```
/harness-plan <需求>
        │
        ▼
┌─────────────────────────────────────┐
│ Step 1: 初始化                       │
│ scripts/init-state.sh <name> <type>  │
│ 创建: .harness/HARNESS-STATE.md      │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 2: 启动 Planner Agent           │
│ sessions_spawn({                     │
│   task: "@agents/planner.md\n...",   │
│   runtime: "subagent",               │
│   mode: "run"                        │
│ })                                   │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 3: 等待 Agent 完成              │
│ 输出:                                │
│ - docs/REQUIREMENTS.md               │
│ - docs/DESIGN.md                     │
│ - .harness/TASKS.md                  │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 4: 更新状态                     │
│ scripts/update-state.sh phase plan in_progress │
└─────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────┐
│ Step 5: Gate P 检查                  │
│ scripts/gates/plan-gate.sh           │
└─────────────────────────────────────┘
        │
   ┌────┴────┐
   │         │
   ▼         ▼
 PASS    BLOCKER
   │         │
   ▼         ▼
完成    等待用户确认
        "设计没问题"
```

---

## 关键步骤

### Step 1: 初始化

```bash
# 解析参数
PROJECT_NAME=$(echo "$需求" | 提取关键词)
FLOW_TYPE="${type:-skill}"

# 执行初始化
./scripts/init-state.sh "$PROJECT_NAME" "$FLOW_TYPE"
```

### Step 2: 启动 Agent

```javascript
sessions_spawn({
  task: `
@agents/planner.md

## 用户需求
${需求}

## 项目类型
${FLOW_TYPE}

## 约束条件
- 技术栈: OpenClaw/TypeScript
- 目标平台: Node.js
`,
  runtime: 'subagent',
  mode: 'run'
})
```

### Step 3: 验证产出

```bash
# 检查文件是否存在
[ -f docs/REQUIREMENTS.md ] || exit 1
[ -f docs/DESIGN.md ] || exit 1
[ -f .harness/TASKS.md ] || exit 1
```

### Step 4: Gate P 检查

```bash
./scripts/gates/plan-gate.sh
EXIT_CODE=$?

case $EXIT_CODE in
  0) echo "Gate 通过" ;;
  1) echo "Gate 失败" ;;
  2) echo "需要用户确认" ;;
esac
```

---

## 用户交互

### BLOCKER 提示

```
🚫 P-G07: 需要用户确认设计（BLOCKER）

请查看以下文件：
  - docs/REQUIREMENTS.md
  - docs/DESIGN.md

确认设计符合预期后，回复: 设计没问题，继续实现
```

### 用户确认处理

```
用户: "设计没问题，继续实现"
        │
        ▼
scripts/update-state.sh confirm design
        │
        ▼
scripts/gates/plan-gate.sh (重新检查)
        │
        ▼
PASS → 更新状态为 completed
```

---

*Plan 阶段工作流*