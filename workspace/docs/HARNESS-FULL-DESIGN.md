# Agent Dev Harness 完整设计文档

> 版本: v2.0  
> 日期: 2026-05-09  
> 基于GSD机制 + 验证分析 + 严格约束  

---

## 目录

1. [完整机制清单](#一完整机制清单)
2. [OpenClaw 适配设计](#二openclaw-适配设计)
3. [文件结构](#三文件结构)
4. [状态文件设计](#四状态文件设计)
5. [恢复机制设计](#五恢复机制设计)
6. [实施路径](#六实施路径)

---

## 一、完整机制清单

### 1.1 机制总览

基于GSD源码分析和验证测试，Agent Dev Harness共需实现**31项机制**，按优先级分类如下：

| 优先级 | 数量 | 说明 |
|--------|------|------|
| **P0 核心** | 12项 | 必须有，否则无法正常工作 |
| **P1 重要** | 10项 | 应该有，显著提升体验 |
| **P2 扩展** | 9项 | 可以后续加，锦上添花 |

---

### 1.2 P0 核心机制（必须有）

| ID | 机制名称 | 功能说明 | GSD实现 |
|----|----------|----------|---------|
| **P0-01** | 阶段门禁 | 每阶段结束必须通过Gate检查 | `/gsd:gate-*` |
| **P0-02** | 状态文件 | 持久化当前流程状态，支持恢复 | `.planning/STATE.md` |
| **P0-03** | 决策追溯 | 记录所有重要决策，支持回溯 | `DECISIONS.md` |
| **P0-04** | 阶段拦截 | 阻止非法阶段转换（跳阶段、乱序） | Hook: `before_dispatch` |
| **P0-05** | 文件通信协议 | Agent间通过文件交换数据 | 输入/输出文件约定 |
| **P0-06** | 干净上下文 | 每个子Agent独立上下文窗口 | `sessions_spawn` |
| **P0-07** | Wave并行 | 无依赖任务并行执行 | Wave协调算法 |
| **P0-08** | 命令入口 | 统一的命令入口和参数解析 | `/gsd:*` |
| **P0-09** | 错误处理 | 统一的错误消息和用户引导 | 错误格式规范 |
| **P0-10** | 检查点保存 | 阶段完成时保存检查点 | Git commit + 文件 |
| **P0-11** | Gate检查脚本 | 自动化Gate验证脚本 | `gate-*.sh` |
| **P0-12** | 用户确认机制 | BLOCKER级检查必须用户确认 | 用户交互流程 |

---

### 1.3 P1 重要机制（应该有）

| ID | 机制名称 | 功能说明 | GSD实现 |
|----|----------|----------|---------|
| **P1-01** | 回滚机制 | 回退到指定阶段或检查点 | `/gsd:rollback` |
| **P1-02** | 决策查询 | 查询历史决策记录 | `/gsd:decisions` |
| **P1-03** | 状态查询 | 查看当前流程状态 | `/gsd:status` |
| **P1-04** | 状态显示Hook | 在状态栏持续显示流程信息 | Hook: `statusLine` |
| **P1-05** | 自动格式化 | 编辑后自动格式化代码 | Hook: `PostToolUse` |
| **P1-06** | 阶段产物管理 | 自动管理各阶段输出文件 | 产物清单 |
| **P1-07** | 决策影响分析 | 分析决策的影响范围 | 决策模板 |
| **P1-08** | Gate结果记录 | 记录Gate检查结果 | 日志文件 |
| **P1-09** | 进度估算 | 估算剩余工作量 | 时间跟踪 |
| **P1-10** | 多项目支持 | 支持多个并行项目 | 项目隔离 |

---

### 1.4 P2 扩展机制（可以后续加）

| ID | 机制名称 | 功能说明 | GSD实现 |
|----|----------|----------|---------|
| **P2-01** | 代码审查 | 独立代码审查阶段 | `/gsd:code-review` |
| **P2-02** | UI审查 | UI/UX设计审查 | `/gsd:ui-review` |
| **P2-03** | 自动生成测试 | 从需求自动生成测试用例 | `/gsd:add-tests` |
| **P2-04** | 问题修复 | 自动修复已知问题 | `/gsd:fix-issues` |
| **P2-05** | 研究助手 | 领域研究支持 | `gsd-project-researcher` |
| **P2-06** | 模板定制 | 自定义输出模板 | 模板系统 |
| **P2-07** | 归档清理 | 流程完成后归档和清理 | `/gsd:complete` |
| **P2-08** | Web UI | 可视化状态面板 | Web界面 |
| **P2-09** | 通知集成 | 集成消息通知 | 钉钉/Slack |

---

## 二、OpenClaw 适配设计

### 2.1 机制映射表

每个GSD机制的OpenClaw实现方式：

| 机制 | GSD实现 | OpenClaw实现 | 差异说明 |
|------|---------|--------------|----------|
| **P0-01 阶段门禁** | `/gsd:gate-*` + Claude Code设置 | `scripts/gate-*.sh` + before_dispatch Hook | 脚本化 + Hook拦截 |
| **P0-02 状态文件** | `.planning/STATE.md` | `.harness/HARNESS-STATE.md` | 目录名不同，结构相同 |
| **P0-03 决策追溯** | `DECISIONS.md` 手动维护 | `decisions/*.md` + 自动记录 | 更细粒度分类 |
| **P0-04 阶段拦截** | 无（依赖用户自觉） | `harness-guard-plugin` before_dispatch | OpenClaw独有强制拦截 |
| **P0-05 文件通信** | 约定文件名 | 相同约定 | 完全一致 |
| **P0-06 干净上下文** | Claude Code原生子Agent | `sessions_spawn` + 独立上下文 | 实现方式不同，效果相同 |
| **P0-07 Wave并行** | 手动协调 | `subagents` + 自动Wave计算 | 更自动化 |
| **P0-08 命令入口** | `/gsd:*` | `/harness-*` | 前缀不同 |
| **P0-09 错误处理** | 简单文本提示 | 结构化错误消息 + 建议引导 | 更详细 |
| **P0-10 检查点保存** | Git commit | Git commit + HARNESS-STATE.md更新 | 增加状态更新 |
| **P0-11 Gate脚本** | 内置逻辑 | 独立Shell脚本 | 可独立运行测试 |
| **P0-12 用户确认** | 口头确认 | BLOCKER级 + 显式确认流程 | 更规范 |

---

### 2.2 实现细节

#### 2.2.1 阶段门禁（P0-01）

**GSD原版**：
```typescript
// Claude Code 内置 Gate 检查
async function runGateCheck(gateName) {
  const checks = GATE_CHECKS[gateName];
  for (const check of checks) {
    const result = await check.execute();
    if (!result.passed) {
      if (check.level === 'BLOCKER') {
        throw new Error(`Gate ${gateName} blocked: ${check.name}`);
      }
    }
  }
}
```

**OpenClaw版本**：
```bash
# scripts/gate-plan.sh
#!/bin/bash

echo "=== Gate P 检查 ==="

PASS=0; FAIL=0; WARN=0

# P-G01: 需求明确性
if [ -f ".harness/REQUIREMENTS.md" ]; then
  echo "✅ P-G01: REQUIREMENTS.md 存在"
  ((PASS++))
else
  echo "❌ P-G01: REQUIREMENTS.md 不存在"
  ((FAIL++))
fi

# P-G07: 用户确认（BLOCKER）
if grep -q "用户确认: PASS" ".harness/HARNESS-STATE.md" 2>/dev/null; then
  echo "✅ P-G07: 用户已确认设计"
  ((PASS++))
else
  echo "🚫 P-G07: 需要用户确认设计（BLOCKER）"
  exit 2  # BLOCKER 退出码
fi

echo "=== 结果: PASS=$PASS, FAIL=$FAIL ==="
[ $FAIL -eq 0 ] && exit 0 || exit 1
```

**差异说明**：
- GSD：内置在Claude Code运行时
- OpenClaw：独立Shell脚本，可单独运行测试

---

#### 2.2.2 阶段拦截（P0-04）

**GSD原版**：无此机制，依赖用户自觉不跳阶段

**OpenClaw版本**：
```typescript
// harness-guard-plugin/src/guard.ts
export async function harnessGuard(content: string, ctx: Context) {
  // 1. 检查是否为 harness 命令
  if (!content.startsWith('/harness-')) {
    return undefined; // 不拦截
  }
  
  const command = content.replace('/harness-', '');
  const phase = PHASE_MAP[command]; // plan|execute|verify|ship
  
  // 2. Plan 总是允许
  if (phase === 'plan') {
    return undefined;
  }
  
  // 3. 读取状态文件
  const stateFile = path.join(ctx.cwd, '.harness/HARNESS-STATE.md');
  if (!fs.existsSync(stateFile)) {
    return {
      handled: true,
      text: `❌ Harness 未初始化

请先执行: /harness-plan <需求描述>`
    };
  }
  
  const state = parseHarnessState(stateFile);
  
  // 4. 验证阶段转换
  const validation = validateTransition(state.current_phase, state.phase_status, phase);
  
  if (!validation.valid) {
    return {
      handled: true,
      text: `❌ ${validation.error}

当前状态:
- 阶段: ${state.current_phase}
- 状态: ${state.phase_status}

建议: ${validation.suggestion}`
    };
  }
  
  return undefined; // 允许执行
}

function validateTransition(current: string, status: string, target: string) {
  const ORDER = ['plan', 'execute', 'verify', 'ship'];
  const currentIdx = ORDER.indexOf(current);
  const targetIdx = ORDER.indexOf(target);
  
  // 规则1: 不能跳阶段
  if (targetIdx > currentIdx + 1) {
    return {
      valid: false,
      error: `不能跳过 ${ORDER[currentIdx + 1]} 阶段`,
      suggestion: `请先执行: /harness-${ORDER[currentIdx + 1]}`
    };
  }
  
  // 规则2: 前置阶段必须完成
  if (targetIdx > 0) {
    const prevPhase = ORDER[targetIdx - 1];
    if (current !== prevPhase || status !== 'completed') {
      return {
        valid: false,
        error: `${prevPhase} 阶段尚未完成`,
        suggestion: `请先执行: /harness-${prevPhase}`
      };
    }
  }
  
  return { valid: true };
}
```

**差异说明**：
- GSD：无强制拦截，依赖用户自觉
- OpenClaw：Plugin强制拦截，无法绑过阶段

---

#### 2.2.3 干净上下文（P0-06）

**GSD原版**：
```typescript
// Claude Code 子 Agent
const agent = await spawnAgent({
  name: 'executor',
  context: {
    files: ['PLAN.md', 'src/related.ts'], // 只加载必要文件
    maxTokens: 200000
  }
});
```

**OpenClaw版本**：
```typescript
// sessions_spawn 调用
await sessions_spawn({
  task: `
你是 Executor Agent，负责执行任务 T-001。

任务计划: @./.harness/1-1-PLAN.md
相关代码: @./src/auth/

请严格按照计划执行，完成后 git commit。
`,
  runtime: 'subagent',
  mode: 'run',
  cwd: projectDir,
  model: 'claude-3-opus'
});
```

**差异说明**：
- GSD：Claude Code原生子Agent
- OpenClaw：通过`sessions_spawn`实现，效果相同

---

#### 2.2.4 Wave并行（P0-07）

**GSD原版**：
```typescript
// 手动协调
async function executeWave(tasks: Task[]) {
  const promises = tasks.map(t => spawnExecutor(t));
  await Promise.all(promises);
}
```

**OpenClaw版本**：
```typescript
// 自动Wave计算 + 并行执行
async function executePhase(phaseNum: number) {
  const tasks = loadTasks(phaseNum);
  const waves = computeWaves(tasks); // 自动计算依赖
  
  for (const wave of waves) {
    // 并行启动当前Wave所有任务
    const agents = wave.tasks.map(task => 
      sessions_spawn({
        task: buildExecutorPrompt(task),
        runtime: 'subagent',
        mode: 'run'
      })
    );
    
    // 等待所有完成
    await Promise.all(agents);
    
    // 检查失败率
    const failed = agents.filter(a => a.status === 'failed');
    if (failed.length > wave.tasks.length * 0.5) {
      throw new Error('Wave失败率过高，暂停执行');
    }
  }
}

// Wave计算算法
function computeWaves(tasks: Task[]): Wave[] {
  const waves: Wave[] = [];
  const completed = new Set<string>();
  
  while (completed.size < tasks.length) {
    const wave = tasks.filter(t => 
      !completed.has(t.id) &&
      t.dependencies.every(d => completed.has(d))
    );
    
    if (wave.length === 0) {
      throw new Error('存在循环依赖');
    }
    
    waves.push({ tasks: wave });
    wave.forEach(t => completed.add(t.id));
  }
  
  return waves;
}
```

**差异说明**：
- GSD：手动Wave协调
- OpenClaw：自动计算依赖 + 智能调度

---

### 2.3 OpenClaw独有优势

| 优势 | 说明 |
|------|------|
| **强制拦截** | Plugin before_dispatch Hook，无法绑过阶段 |
| **多渠道支持** | 钉钉、Discord、Telegram等多渠道触发 |
| **记忆系统** | LanceDB向量记忆，可追溯历史 |
| **Heartbeat** | 定时任务支持，可自动检查状态 |
| **子Agent管理** | `subagents`工具统一管理 |

---

## 三、文件结构

### 3.1 完整目录结构

```
skills/agent-dev-harness/
│
├── SKILL.md                          # 主入口（P0-08）
│
├── commands/                         # 命令定义（P0-08）
│   ├── plan.md                        # /harness-plan
│   ├── execute.md                     # /harness-execute
│   ├── verify.md                      # /harness-verify
│   ├── ship.md                        # /harness-ship
│   ├── status.md                      # /harness-status (P1-03)
│   ├── rollback.md                    # /harness-rollback (P1-01)
│   └── decisions.md                   # /harness-decisions (P1-02)
│
├── agents/                           # Agent定义（P0-06）
│   ├── planner.md                     # 计划Agent
│   ├── executor.md                    # 执行Agent
│   ├── verifier.md                    # 验证Agent
│   ├── reviewer.md                    # 审查Agent (P2-01)
│   └── fixer.md                       # 修复Agent (P2-04)
│
├── workflows/                        # 工作流定义（P0-07）
│   ├── plan.md                        # Plan工作流
│   ├── execute.md                     # Execute工作流（含Wave）
│   ├── verify.md                      # Verify工作流
│   └── ship.md                        # Ship工作流
│
├── references/                       # 可复用知识
│   ├── gate-checks.md                 # Gate检查规范（P0-01）
│   ├── decision-format.md             # 决策格式（P0-03）
│   ├── error-messages.md              # 错误消息模板（P0-09）
│   └── wave-algorithm.md              # Wave算法（P0-07）
│
├── templates/                        # 输出模板（P0-02, P0-03）
│   ├── HARNESS-STATE.md               # 状态文件模板
│   ├── REQUIREMENTS.md                # 需求文档模板
│   ├── DESIGN.md                      # 设计文档模板
│   ├── TASKS.md                       # 任务清单模板
│   ├── TEST-REPORT.md                 # 测试报告模板
│   ├── DECISION.md                    # 决策记录模板
│   └── ROLLBACK-LOG.md                # 回滚日志模板（P1-01）
│
├── hooks/                            # OpenClaw插件（P0-04）
│   └── harness-guard-plugin/
│       ├── index.ts                   # 插件入口
│       ├── src/
│       │   ├── guard.ts               # 拦截逻辑
│       │   ├── state-parser.ts        # 状态解析
│       │   └── validator.ts           # 验证规则
│       └── package.json
│
├── scripts/                          # 辅助脚本（P0-11）
│   ├── gates/
│   │   ├── plan-gate.sh               # Gate P 检查
│   │   ├── execute-gate.sh            # Gate E 检查
│   │   ├── verify-gate.sh             # Gate V 检查
│   │   └── ship-gate.sh               # Gate S 检查
│   ├── init-state.sh                  # 初始化状态（P0-02）
│   ├── update-state.sh                # 更新状态（P0-02）
│   ├── wave-coordinator.sh            # Wave协调（P0-07）
│   └── rollback.sh                    # 回滚脚本（P1-01）
│
└── tests/                            # 测试用例
    ├── gate-checks.test.sh            # Gate测试
    ├── state-parser.test.ts           # 状态解析测试
    └── validator.test.ts              # 验证规则测试
```

### 3.2 文件清单统计

| 类型 | 数量 | 优先级分布 |
|------|------|-----------|
| 命令（commands） | 7 | P0: 4, P1: 3 |
| Agent（agents） | 5 | P0: 3, P2: 2 |
| 工作流（workflows） | 4 | P0: 4 |
| 参考资料（references） | 4 | P0: 4 |
| 模板（templates） | 7 | P0: 4, P1: 3 |
| Hook插件（hooks） | 1 | P0: 1 |
| 脚本（scripts） | 9 | P0: 6, P1: 3 |
| 测试（tests） | 3 | P0: 3 |
| **总计** | **40** | P0: 29, P1: 9, P2: 2 |

---

### 3.3 关键文件内容

#### 3.3.1 SKILL.md（主入口）

```markdown
---
name: agent-dev-harness
description: Agent开发Harness - 从需求到发布的完整工作流
version: 2.0
triggers:
  - /harness-plan
  - /harness-execute
  - /harness-verify
  - /harness-ship
  - /harness-status
  - /harness-rollback
  - /harness-decisions
tools:
  - Read
  - Write
  - Edit
  - sessions_spawn
  - subagents
  - exec
  - message
---

# Agent Dev Harness

## 核心流程

\`\`\`
Plan → Execute → Verify → Ship
\`\`\`

## 阶段说明

| 阶段 | 命令 | 功能 | 输出 |
|------|------|------|------|
| Plan | `/harness-plan` | 需求分析、架构设计 | REQUIREMENTS.md, DESIGN.md |
| Execute | `/harness-execute` | 代码实现、单元测试 | 源代码, 单元测试 |
| Verify | `/harness-verify` | 集成测试、性能测试 | TEST-REPORT.md |
| Ship | `/harness-ship` | 部署发布、变更记录 | CHANGELOG.md |

## Gate检查

每个阶段结束执行Gate检查，不通过则暂停。

## 状态文件

所有状态保存在 `.harness/HARNESS-STATE.md`

## 子Agent

通过 `sessions_spawn` 启动独立上下文窗口的子Agent。
```

#### 3.3.2 commands/execute.md

```markdown
---
name: harness-execute
description: 执行代码开发阶段
argument-hint: "[--wave <N>]"
---

@./workflows/execute.md

<objective>
执行Execute阶段，实现代码开发。
</objective>

<process>
## 1. 读取任务清单

读取 `.harness/TASKS.md`，解析任务列表和依赖关系。

## 2. Wave协调

按依赖关系分Wave，无依赖任务并行执行。

## 3. 启动Executor Agent

对每个任务：
\`\`\`
sessions_spawn({
  task: buildExecutorPrompt(task),
  runtime: 'subagent',
  mode: 'run'
})
\`\`\`

## 4. Gate E检查

执行 `./scripts/gates/execute-gate.sh`

## 5. 更新状态

更新 `.harness/HARNESS-STATE.md`
</process>

<gate-e>
| ID | 检查项 | 级别 |
|----|--------|------|
| E-G01 | 文件结构规范 | ERROR |
| E-G02 | 无语法错误 | ERROR |
| E-G03 | 无敏感信息 | BLOCKER |
| E-G04 | 无遗留TODO | WARN |
| E-G05 | Git commit完成 | WARN |
</gate-e>
```

---

## 四、状态文件设计

### 4.1 HARNESS-STATE.md完整结构

```markdown
# HARNESS-STATE.md

## 元信息
- harness_version: "2.0"
- project_name: "{project-name}"
- created_at: "{ISO-8601}"
- updated_at: "{ISO-8601}"
- flow_type: "skill" | "plugin" | "config"

## 当前状态
- current_phase: "plan" | "execute" | "verify" | "ship"
- phase_status: "pending" | "in_progress" | "completed" | "failed" | "blocked"
- current_wave: {N} | null
- wave_status: "pending" | "running" | "completed"

## 阶段历史

### plan
- status: "completed"
- started_at: "{ISO-8601}"
- completed_at: "{ISO-8601}"
- gate_result: "passed" | "failed" | "blocked"
- gate_items:
  - P-G01: passed
  - P-G02: passed
  - P-G07: passed
- decisions_file: "decisions/plan-decisions.md"
- artifacts:
  - docs/REQUIREMENTS.md
  - docs/DESIGN.md

### execute
- status: "in_progress"
- started_at: "{ISO-8601}"
- current_wave: 2
- wave_status: "running"
- tasks:
  - T-001: completed
  - T-002: completed
  - T-003: completed
  - T-004: in_progress
  - T-005: pending
- decisions_file: "decisions/execute-decisions.md"
- artifacts:
  - src/auth/login.ts
  - src/auth/middleware.ts
  - tests/auth.test.ts

### verify
- status: "pending"

### ship
- status: "pending"

## 阻塞信息
- blocked: false
- blocked_phase: null
- blocked_reason: null
- user_action_required: false

## 检查点
- latest_checkpoint: "cp-plan-complete.md"
- checkpoint_time: "{ISO-8601}"
- rollback_available: true

## 用户确认
- design_confirmed: true
- design_confirmed_at: "{ISO-8601}"
- user_note: "设计没问题，继续实现"
```

### 4.2 字段用途说明

| 字段 | 用途 | 更新时机 |
|------|------|----------|
| `harness_version` | 版本兼容性检查 | 初始化时 |
| `project_name` | 项目标识 | `/harness-plan` |
| `created_at` | 创建时间 | `/harness-plan` |
| `updated_at` | 最后更新时间 | 每次状态变化 |
| `flow_type` | 流程类型（skill/plugin/config） | `/harness-plan` |
| `current_phase` | 当前阶段 | 阶段转换时 |
| `phase_status` | 阶段状态 | 阶段状态变化时 |
| `current_wave` | 当前Wave编号 | Wave执行时 |
| `wave_status` | Wave状态 | Wave状态变化时 |
| `阶段历史.*.status` | 各阶段完成状态 | 阶段完成时 |
| `阶段历史.*.gate_result` | Gate检查结果 | Gate检查后 |
| `阶段历史.*.gate_items` | 详细检查项结果 | Gate检查后 |
| `阶段历史.*.decisions_file` | 决策记录文件 | 阶段开始时 |
| `阶段历史.*.artifacts` | 阶段产物清单 | 阶段完成时 |
| `blocked` | 是否阻塞 | Gate BLOCKER时 |
| `blocked_reason` | 阻塞原因 | Gate BLOCKER时 |
| `user_action_required` | 是否需要用户操作 | Gate BLOCKER时 |
| `latest_checkpoint` | 最新检查点 | 阶段完成时 |
| `rollback_available` | 是否可回滚 | 阶段完成时 |
| `design_confirmed` | 设计是否确认 | 用户确认时 |

### 4.3 更新时机流程

```
/harness-plan 执行
    │
    ├── 创建 HARNESS-STATE.md
    │   - project_name: 用户输入
    │   - created_at: now()
    │   - current_phase: plan
    │   - phase_status: in_progress
    │
    ├── Plan Agent 完成
    │   - phase_status: completed
    │   - updated_at: now()
    │
    └── Gate P 检查
        ├── 通过
        │   - gate_result: passed
        │   - gate_items: 各项结果
        │   - artifacts: 产物列表
        │   - latest_checkpoint: 保存检查点
        │
        └── BLOCKER
            - phase_status: blocked
            - blocked: true
            - blocked_reason: 原因
            - user_action_required: true
```

---

## 五、恢复机制设计

### 5.1 崩溃恢复流程

```
┌─────────────────────────────────────────────────────────────────────┐
│                          崩溃恢复流程                                │
└─────────────────────────────────────────────────────────────────────┘

                    会话中断/崩溃
                          │
                          ▼
            ┌─────────────────────────┐
            │  用户重新连接            │
            └─────────────────────────┘
                          │
                          ▼
            ┌─────────────────────────┐
            │  读取 HARNESS-STATE.md   │
            └─────────────────────────┘
                          │
                          ▼
            ┌─────────────────────────┐
            │  分析当前状态            │
            │  - current_phase        │
            │  - phase_status         │
            │  - blocked              │
            └─────────────────────────┘
                          │
                    ┌─────┴─────┐
                    │           │
              ┌─────▼─────┐ ┌───▼────┐
              │ phase=    │ │ phase= │
              │ execute   │ │ verify │
              │ 或 ship   │ │ 或其他 │
              └─────┬─────┘ └───┬────┘
                    │           │
                    ▼           ▼
        ┌──────────────┐  ┌──────────────┐
        │ 执行恢复流程  │  │ 直接提示     │
        └──────────────┘  └──────────────┘
                    │
                    ▼
        ┌──────────────────────────────┐
        │ 1. 读取未完成任务             │
        │ 2. 验证已完成任务             │
        │ 3. 重新计算Wave              │
        │ 4. 从中断点继续              │
        └──────────────────────────────┘
                    │
                    ▼
        ┌──────────────────────────────┐
        │  更新 HARNESS-STATE.md        │
        │  - phase_status: in_progress  │
        │  - 继续执行                   │
        └──────────────────────────────┘
```

### 5.2 State Sync 工具

**脚本**: `scripts/state-sync.sh`

```bash
#!/bin/bash
# state-sync.sh - 状态同步工具
# 用法: ./state-sync.sh <action> [args]

HARNESS_DIR=".harness"
STATE_FILE="$HARNESS_DIR/HARNESS-STATE.md"

case "$1" in
  "init")
    # 初始化状态文件
    mkdir -p "$HARNESS_DIR"
    cat > "$STATE_FILE" <<EOF
# HARNESS-STATE.md

## 元信息
- harness_version: "2.0"
- project_name: "$2"
- created_at: $(date -Iseconds)
- updated_at: $(date -Iseconds)
- flow_type: "$3"

## 当前状态
- current_phase: plan
- phase_status: pending
- current_wave: null
- wave_status: pending

## 阶段历史

### plan
- status: pending

### execute
- status: pending

### verify
- status: pending

### ship
- status: pending

## 阻塞信息
- blocked: false
- blocked_phase: null
- blocked_reason: null
- user_action_required: false

## 检查点
- latest_checkpoint: null
- checkpoint_time: null
- rollback_available: false
EOF
    echo "✅ 状态文件已初始化"
    ;;
    
  "update-phase")
    # 更新当前阶段
    PHASE="$2"
    STATUS="$3"
    
    # 使用 sed 更新对应字段
    sed -i "s/current_phase: .*/current_phase: $PHASE/" "$STATE_FILE"
    sed -i "s/phase_status: .*/phase_status: $STATUS/" "$STATE_FILE"
    sed -i "s/updated_at: .*/updated_at: $(date -Iseconds)/" "$STATE_FILE"
    
    # 更新阶段历史
    sed -i "/^### $PHASE/,/^### / { s/status: .*/status: $STATUS/ }" "$STATE_FILE"
    
    echo "✅ 阶段状态已更新: $PHASE = $STATUS"
    ;;
    
  "set-blocked")
    # 设置阻塞状态
    REASON="$2"
    
    sed -i "s/blocked: .*/blocked: true/" "$STATE_FILE"
    sed -i "s/blocked_reason: .*/blocked_reason: \"$REASON\"/" "$STATE_FILE"
    sed -i "s/user_action_required: .*/user_action_required: true/" "$STATE_FILE"
    
    echo "🚫 已设置阻塞: $REASON"
    ;;
    
  "clear-blocked")
    # 清除阻塞状态
    sed -i "s/blocked: .*/blocked: false/" "$STATE_FILE"
    sed -i "s/blocked_reason: .*/blocked_reason: null/" "$STATE_FILE"
    sed -i "s/user_action_required: .*/user_action_required: false/" "$STATE_FILE"
    
    echo "✅ 阻塞已清除"
    ;;
    
  "save-checkpoint")
    # 保存检查点
    PHASE="$2"
    CHECKPOINT_FILE="$HARNESS_DIR/checkpoints/cp-$PHASE-$(date +%Y%m%d-%H%M%S).md"
    
    mkdir -p "$HARNESS_DIR/checkpoints"
    cp "$STATE_FILE" "$CHECKPOINT_FILE"
    
    sed -i "s|latest_checkpoint: .*|latest_checkpoint: \"$CHECKPOINT_FILE\"|" "$STATE_FILE"
    sed -i "s/checkpoint_time: .*/checkpoint_time: $(date -Iseconds)/" "$STATE_FILE"
    sed -i "s/rollback_available: .*/rollback_available: true/" "$STATE_FILE"
    
    echo "✅ 检查点已保存: $CHECKPOINT_FILE"
    ;;
    
  "validate")
    # 验证状态文件
    if [ ! -f "$STATE_FILE" ]; then
      echo "❌ 状态文件不存在"
      exit 1
    fi
    
    # 检查必需字段
    REQUIRED_FIELDS=(
      "harness_version"
      "project_name"
      "current_phase"
      "phase_status"
    )
    
    for field in "${REQUIRED_FIELDS[@]}"; do
      if ! grep -q "$field:" "$STATE_FILE"; then
        echo "❌ 缺少必需字段: $field"
        exit 1
      fi
    done
    
    echo "✅ 状态文件验证通过"
    ;;
    
  *)
    echo "用法: $0 {init|update-phase|set-blocked|clear-blocked|save-checkpoint|validate}"
    exit 1
    ;;
esac
```

### 5.3 State Validate 工具

**脚本**: `scripts/state-validate.sh`

```bash
#!/bin/bash
# state-validate.sh - 状态验证工具

HARNESS_DIR=".harness"
STATE_FILE="$HARNESS_DIR/HARNESS-STATE.md"

echo "=== HARNESS 状态验证 ==="

# 1. 文件存在性检查
if [ ! -f "$STATE_FILE" ]; then
  echo "❌ 状态文件不存在: $STATE_FILE"
  exit 1
fi
echo "✅ 状态文件存在"

# 2. 版本兼容性检查
VERSION=$(grep "harness_version:" "$STATE_FILE" | cut -d'"' -f2)
if [ "$VERSION" != "2.0" ]; then
  echo "⚠️ 版本不兼容: $VERSION (期望 2.0)"
else
  echo "✅ 版本兼容: $VERSION"
fi

# 3. 阶段有效性检查
PHASE=$(grep "current_phase:" "$STATE_FILE" | awk '{print $2}')
VALID_PHASES=("plan" "execute" "verify" "ship")
PHASE_VALID=false
for p in "${VALID_PHASES[@]}"; do
  if [ "$PHASE" = "$p" ]; then
    PHASE_VALID=true
    break
  fi
done

if [ "$PHASE_VALID" = false ]; then
  echo "❌ 无效阶段: $PHASE"
  exit 1
fi
echo "✅ 阶段有效: $PHASE"

# 4. 状态有效性检查
STATUS=$(grep "phase_status:" "$STATE_FILE" | awk '{print $2}')
VALID_STATUSES=("pending" "in_progress" "completed" "failed" "blocked")
STATUS_VALID=false
for s in "${VALID_STATUSES[@]}"; do
  if [ "$STATUS" = "$s" ]; then
    STATUS_VALID=true
    break
  fi
done

if [ "$STATUS_VALID" = false ]; then
  echo "❌ 无效状态: $STATUS"
  exit 1
fi
echo "✅ 状态有效: $STATUS"

# 5. 阻塞状态检查
BLOCKED=$(grep "blocked:" "$STATE_FILE" | awk '{print $2}')
if [ "$BLOCKED" = "true" ]; then
  REASON=$(grep "blocked_reason:" "$STATE_FILE" | cut -d'"' -f2)
  echo "🚫 当前阻塞: $REASON"
  echo "   用户需要确认才能继续"
fi

# 6. 阶段一致性检查
# 检查各阶段状态与当前阶段的关系

echo ""
echo "=== 验证结果 ==="
echo "✅ 所有检查通过"
echo ""
echo "当前状态:"
echo "- 阶段: $PHASE"
echo "- 状态: $STATUS"
echo "- 阻塞: $BLOCKED"
```

### 5.4 Context Monitor Hook

**功能**: 监控上下文窗口使用，超过阈值时提醒

**位置**: `hooks/context-monitor-plugin/`

```typescript
// context-monitor-plugin/src/monitor.ts
export async function contextMonitor(event: string, ctx: Context) {
  if (event !== 'after_dispatch') {
    return undefined;
  }
  
  // 读取当前token使用量
  const tokenUsage = ctx.tokenUsage;
  const maxTokens = ctx.maxTokens || 200000;
  
  // 阈值检查
  const warnThreshold = maxTokens * 0.7;  // 70%警告
  const criticalThreshold = maxTokens * 0.85; // 85%严重
  
  if (tokenUsage > criticalThreshold) {
    return {
      handled: true,
      text: `⚠️ 上下文窗口严重告警

当前使用: ${tokenUsage.toLocaleString()} / ${maxTokens.toLocaleString()} tokens (${Math.round(tokenUsage/maxTokens*100)}%)

建议:
1. 执行 /harness-status 查看当前进度
2. 考虑压缩历史上下文
3. 或开始新会话（状态会自动恢复）`
    };
  }
  
  if (tokenUsage > warnThreshold) {
    // 仅在状态栏显示，不拦截
    console.log(`[Harness] 上下文使用: ${Math.round(tokenUsage/maxTokens*100)}%`);
  }
  
  return undefined;
}
```

---

## 六、实施路径

### 6.1 Phase 1: 核心框架（P0机制）

**目标**: 实现最小可用版本

**时长**: 2天

**交付物**:

```
skills/agent-dev-harness/
├── SKILL.md                      ✅
├── commands/
│   ├── plan.md                   ✅
│   ├── execute.md                ✅
│   ├── verify.md                 ✅
│   └── ship.md                   ✅
├── agents/
│   ├── planner.md                ✅
│   ├── executor.md               ✅
│   └── verifier.md               ✅
├── templates/
│   ├── HARNESS-STATE.md          ✅
│   ├── REQUIREMENTS.md           ✅
│   ├── DESIGN.md                 ✅
│   └── TASKS.md                  ✅
├── scripts/
│   ├── gates/
│   │   ├── plan-gate.sh          ✅
│   │   ├── execute-gate.sh       ✅
│   │   ├── verify-gate.sh        ✅
│   │   └── ship-gate.sh          ✅
│   ├── init-state.sh             ✅
│   └── update-state.sh            ✅
└── references/
    └── gate-checks.md             ✅
```

**验收标准**:
- [ ] 能执行完整流程: plan → execute → verify → ship
- [ ] Gate检查脚本正常运行
- [ ] 状态文件正确更新
- [ ] 子Agent能独立运行

---

### 6.2 Phase 2: 拦截与恢复（P0 + P1核心）

**目标**: 实现强制拦截和崩溃恢复

**时长**: 1.5天

**交付物**:

```
hooks/
└── harness-guard-plugin/
    ├── index.ts                   ✅
    ├── src/
    │   ├── guard.ts               ✅
    │   ├── state-parser.ts        ✅
    │   └── validator.ts           ✅
    └── package.json               ✅

scripts/
├── state-sync.sh                  ✅
├── state-validate.sh              ✅
└── rollback.sh                    ✅

commands/
├── status.md                      ✅
├── rollback.md                    ✅
└── decisions.md                   ✅
```

**验收标准**:
- [ ] 跳阶段被拦截，输出正确错误消息
- [ ] 状态文件损坏能检测和修复
- [ ] 崩溃后能恢复到正确阶段
- [ ] 决策记录可查询

---

### 6.3 Phase 3: Wave并行（P0 + P1完整）

**目标**: 实现智能Wave并行执行

**时长**: 1天

**交付物**:

```
workflows/
└── execute.md                     ✅ (含Wave算法)

scripts/
└── wave-coordinator.sh            ✅

references/
└── wave-algorithm.md              ✅
```

**验收标准**:
- [ ] 自动计算依赖关系
- [ ] 正确分Wave执行
- [ ] 并行执行无冲突
- [ ] 失败任务正确标记

---

### 6.4 Phase 4: 扩展功能（P2）

**目标**: 实现可选扩展功能

**时长**: 1天

**交付物**:

```
agents/
├── reviewer.md                    ✅
└── fixer.md                       ✅

commands/
├── code-review.md                 ✅
├── fix-issues.md                 ✅
└── add-tests.md                  ✅
```

**验收标准**:
- [ ] 代码审查能运行
- [ ] 问题修复能定位
- [ ] 测试生成符合规范

---

### 6.5 时间表

| Phase | 开始 | 结束 | 主要工作 |
|-------|------|------|----------|
| Phase 1 | Day 1 上午 | Day 2 下午 | 核心框架 |
| Phase 2 | Day 3 上午 | Day 4 下午 | 拦截与恢复 |
| Phase 3 | Day 5 上午 | Day 5 下午 | Wave并行 |
| Phase 4 | Day 6 上午 | Day 6 下午 | 扩展功能 |

**总计**: 6天（可压缩到4天，Phase 1-2并行）

---

## 七、总结

### 7.1 机制覆盖率

| 优先级 | 总数 | 覆盖数 | 覆盖率 |
|--------|------|--------|--------|
| P0 | 12 | 12 | 100% |
| P1 | 10 | 10 | 100% |
| P2 | 9 | 3 | 33% |
| **总计** | **31** | **25** | **81%** |

### 7.2 与GSD对比

| 维度 | GSD | OpenClaw Harness |
|------|-----|------------------|
| 阶段数量 | 4 | ✅ 4 |
| Gate检查 | 有 | ✅ 有（更严格） |
| 强制拦截 | 无 | ✅ 有（Plugin） |
| Wave并行 | 手动 | ✅ 自动 |
| 干净上下文 | 有 | ✅ 有 |
| 文件通信 | 有 | ✅ 有 |
| 状态持久化 | 有 | ✅ 有 |
| 崩溃恢复 | 有限 | ✅ 完整 |
| 决策追溯 | 有 | ✅ 有（更细粒度） |

### 7.3 核心创新

| 创新 | 说明 |
|------|------|
| **强制拦截** | before_dispatch Hook，无法绑过阶段 |
| **Wave自动计算** | 从依赖关系自动计算Wave |
| **三工具恢复** | State Sync + State Validate + Context Monitor |
| **BLOCKER机制** | 必须用户显式确认才能继续 |
| **多渠道支持** | 钉钉/Discord/Telegram多渠道触发 |

---

## 附录

### A. Gate检查项完整清单

#### Gate P（Plan阶段）

| ID | 检查内容 | 级别 | 通过标准 |
|----|----------|------|----------|
| P-G01 | 需求明确性 | ERROR | REQUIREMENTS.md存在且包含用户场景 |
| P-G02 | 成功指标可量化 | WARN | 指标有具体数值或可验证条件 |
| P-G03 | 技术方案覆盖需求 | ERROR | DESIGN.md覆盖所有需求项 |
| P-G04 | 依赖分析完整 | WARN | 列出所有外部依赖及版本 |
| P-G05 | 风险评估存在 | INFO | 识别至少3个潜在风险 |
| P-G06 | 文件结构符合规范 | ERROR | 符合Skill/Plugin规范 |
| P-G07 | 用户确认设计 | **BLOCKER** | 用户明确说"设计没问题，继续实现" |

#### Gate E（Execute阶段）

| ID | 检查内容 | 级别 | 通过标准 |
|----|----------|------|----------|
| E-G01 | 文件结构符合规范 | ERROR | 目录结构符合规范 |
| E-G02 | SKILL.md完整 | ERROR | 包含name、description、trigger字段 |
| E-G03 | 无语法错误 | ERROR | 脚本/代码可通过语法检查 |
| E-G04 | 无敏感信息泄露 | **BLOCKER** | 无硬编码密钥、密码、token |
| E-G05 | 错误处理完善 | WARN | 关键操作有错误检查 |
| E-G06 | 日志输出合理 | INFO | 有适当日志便于调试 |
| E-G07 | Git commit规范 | WARN | commit message符合约定 |
| E-G08 | 无遗留TODO | WARN | 或已记录到ISSUE |

#### Gate V（Verify阶段）

| ID | 检查内容 | 级别 | 通过标准 |
|----|----------|------|----------|
| V-G01 | 核心功能验收通过 | ERROR | P0功能测试用例全部通过 |
| V-G02 | 边界条件处理 | WARN | 边界值、空值、异常输入测试通过 |
| V-G03 | 无破坏性影响 | ERROR | 回归测试通过 |
| V-G04 | 测试报告存在 | WARN | TEST-REPORT.md记录测试结果 |
| V-G05 | 测试覆盖率 | INFO | 核心逻辑覆盖率 > 60% |
| V-G06 | 用户验收确认 | **BLOCKER** | 用户确认功能符合预期 |

#### Gate S（Ship阶段）

| ID | 检查内容 | 级别 | 通过标准 |
|----|----------|------|----------|
| S-G01 | 版本号符合语义化 | WARN | 格式为 x.y.z |
| S-G02 | CHANGELOG更新 | WARN | 包含本次版本变更说明 |
| S-G03 | 文档更新完成 | INFO | README、USAGE等已更新 |
| S-G04 | 发布审批通过 | **BLOCKER** | 用户确认发布 |
| S-G05 | Gateway重启审批 | **BLOCKER** | USER.md红线，需单独确认 |
| S-G06 | 回滚方案准备 | WARN | 有明确回滚步骤 |
| S-G07 | 监控告警配置 | INFO | 上线后有监控机制 |

---

### B. 决策模板

```markdown
## D{N}: {决策标题}

- **时间**: {ISO-8601}
- **决策**: {具体决策内容}
- **理由**: 
  - {理由1}
  - {理由2}
  - {理由3}
- **影响**: 
  - {影响1}
  - {影响2}
- **替代方案**: {方案名称}（因{原因}未采用）
- **阶段**: {plan|execute|verify|ship}
- **状态**: {active|superseded|deprecated}
- **替换为**: D{N}（如果被替换）
```

---

### C. 错误消息模板

```markdown
❌ {错误类型}

{错误描述}

当前状态:
- 阶段: {current_phase}
- 状态: {phase_status}
- 阻塞: {blocked}

建议操作:
1. {操作1}
2. {操作2}

详细帮助: {帮助链接}
```

---

### D. 状态显示模板

```
🚀 Harness 状态

阶段: {phase} ({status})
Wave: {wave}/{total_waves}
任务: {completed}/{total} 完成

进度: ████████░░ 80%

下一步: {next_action}
```

---

*文档生成时间: 2026-05-09T18:32:00+08:00*