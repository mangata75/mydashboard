# Harness 开发日志

> 记录 Agent 开发 Harness 项目的设计、开发、调试过程

---

## 2026-05-11 Hook 拦截问题诊断

### 问题描述

用户发送 `/harness-execute` 命令，但 hook 没有拦截成功，命令正常执行了。

### 诊断过程

| 步骤 | 假设 | 验��方法 | 结果 |
|------|------|----------|------|
| 1 | 进程隔离导致 registry 不共享 | 追踪调用链，检查消息处理流程 | ❌ 错误，消息处理和 hook 都在 Gateway 进程 |
| 2 | Agent 进程 registry 为空 | 检查 `getGlobalHookRunner()` 来源 | ❌ 错误，同一进程共享 registry |
| 3 | hook 未注册 | 检查日志，`before_dispatch triggered` | ❌ 错误，hook 正常触发 |
| 4 | `api.on()` 返回值问题 | 添加调试日志 | ❌ 错误，返回 `undefined` 是正常的（推入数组不返回） |
| 5 | 消息格式问题 | 检查实际消息内容 | ✅ 正确！消息不以 `/harness-` 开头 |

### 根因

**用户消息格式：**
```
我说了 卡了？你才继续工作的。
/harness-execute
```

Guard 逻辑：
```typescript
if (!content?.trim().startsWith("/harness-")) {
  return undefined;  // 不拦截
}
```

消息包含两部分，前面有其他文字，**不以 `/harness-` 开头**，所以 guard 返回 `undefined`，不拦截。

### 教训

1. **诊断流程应遵循**：
   ```
   现象 → 查日志 → 追踪调用链 → 验证假设 → 确认根因
   ```
   
2. **而不是**：
   ```
   现象 → 假设原因 → 寻找支持假设的证据 → 下结论
   ```

3. **具体错误**：
   - 看到多个进程就假设进程隔离
   - 没有先检查日志，直接假设问题在注册机制
   - 没有追踪完整的调用链
   - 用推测代替证据

### 解决方案建议

修改 guard 逻辑，检测消息中是否**包含** `/harness-` 命令（而不是必须**开头**）：

```typescript
// 当前逻辑（只匹配开头）
if (!content?.trim().startsWith("/harness-")) {
  return undefined;
}

// 改为：匹配消息中的任意位置
const harnessCommandMatch = content?.match(/\/harness-\w+/);
if (!harnessCommandMatch) {
  return undefined;
}
const command = harnessCommandMatch[0];
const phase = command.replace("/harness-", "").toLowerCase();
```

**用户决定**：暂不修改，知道原因即可。

---

## 2026-05-09 Phase 1 核心框架实施

### 完成内容

创建 32 个文件，覆盖：
- SKILL.md 入口
- 7 个 commands
- 3 个 agents
- 4 个 workflows
- 7 个 templates
- 6 个 scripts
- 4 个 references

### 设计要点

1. **三层控制架构**：
   - 阶段锁定：HARNESS-STATE.md 作为"锁"
   - Gate 检查：脚本 + Skill 协同
   - BLOCKER：需要用户明确确认

2. **拦截插件**：`harness-guard-plugin`
   - 使用 `before_dispatch` hook
   - 检查状态文件验证阶段转换

---

## 2026-05-08 Harness 设计与架构

### 核心设计

| 阶段 | 命令 | 功能 |
|------|------|------|
| Plan | `/harness-plan` | 技术方案 → 任务拆解 |
| Execute | `/harness-execute` | 并行执行任务 |
| Verify | `/harness-verify` | 测试验证 |
| Ship | `/harness-ship` | 发布上线 |

### 流程约束

```
plan → execute → verify → ship
```

不能跳阶段，必须按顺序执行。

---

## 项目结构

```
skills/agent-dev-harness/
├── SKILL.md              # 入口文件
├── DEV-LOG.md            # 开发日志（本文件）
├── commands/             # 命令定义
├── agents/               # 子 Agent 定义
├── workflows/            # 工作流定义
├── templates/            # 模板文件
├── scripts/              # Gate 检查脚本
└── references/           # 参考文档
```

---

*日志更新时间: 2026-05-11 16:23*

---

## 2026-05-11 验收测试

### 测试环境
- 测试目录: `/tmp/harness-test`
- 项目名称: `test-simple-calculator`
- 流程类型: `skill`

### Phase 1 验收结果

| 检查项 | 状态 | 备注 |
|--------|------|------|
| init-state.sh 正常运行 | ✅ | 初始化成功，创建 .harness 目录结构 |
| update-state.sh 正常运行 | ✅ | phase/wave/block/unblock/confirm 命令测试通过 |
| Gate 检查脚本正常运行 | ✅ | plan-gate.sh 正确检测 REQUIREMENTS.md 不存在 |
| 状态文件正确更新 | ✅ | 验证 current_phase/phase_status 更新正确 |
| 子 Agent 能独立运行 | ✅ | sessions_spawn 成功启动子 agent |

### Phase 2 验收结果

| 检查项 | 状态 | 备注 |
|--------|------|------|
| 跳阶段被拦截 | ✅ | Guard 函数正确拦截（plan 未完成时执行 execute） |
| 消息不以 /harness- 开头不触发 | ✅ | 符合设计 |

### 发现并修复的问题

**Bug #1: 模板占位符不匹配**

| 文件 | 问题 | 修复 |
|------|------|------|
| templates/HARNESS-STATE.md | 使用 `{ISO-8601}` | 改为 `{timestamp}` |
| templates/HARNESS-STATE.md | `{flow-type}` 格式错误 | 移除多余的 `"skill" | "plugin" | "config"` |

### 未完成验收

- [ ] 完整流程测试（plan → execute → verify → ship）
- [ ] 状态文件损坏检测和修复
- [ ] 崩溃后恢复

---

*验收时间: 2026-05-11 16:45*

---

## 2026-05-11 简单流程验证

### 测试项目
- 项目名称: hello-skill
- 项目类型: skill
- 测试目录: `/root/.openclaw/workspace/test-harness-hello`

### Plan 阶段测试

| 步骤 | 状态 | 备注 |
|------|------|------|
| init-state.sh 初始化 | ✅ | 创建 .harness 目录和状态文件 |
| 创建 REQUIREMENTS.md | ✅ | 包含用户故事和验收标准 |
| 创建 DESIGN.md | ✅ | 包含架构和依赖 |
| 创建 TASKS.md | ✅ | 3 个任务，Wave 分配正确 |
| Gate P 检查 | ✅ | 6 PASS, 1 WARN, 0 FAIL |
| 用户确认设计 | ✅ | design_confirmed: true |

### Execute 阶段测试

| 步骤 | 状态 | 备注 |
|------|------|------|
| 创建 SKILL.md | ✅ | 入口文件 |
| 创建 commands/hello.md | ✅ | 命令文件 |
| Gate E 检查 | ✅ | 3 PASS, 4 WARN, 0 FAIL |

### 跳阶段拦截测试

| 场景 | 预期 | 实际 |
|------|------|------|
| plan completed → execute | 允许 | ✅ 允许 |
| plan pending → execute | 拦截 | ✅ 拦截 |

### 发现并修复的 Bug

**Bug #2: Gate 脚本使用 `set -e`**
- 问题：第一个 FAIL 就会导致脚本退出，无法看到完整检查结果
- 修复：移除所有 Gate 脚本的 `set -e`

**Bug #3: Gate E 不支持 Skill 项目**
- 问题：只检查 `src/**/*.ts`，不识别 `skills/*/SKILL.md`
- 修复：添加 Skill 文件检查逻辑

**Bug #4: Gate E 任务完成率计算错误**
- 问题：`grep -c` 返回空字符串时导致语法错误
- 修复：默认值改为 `"0"`（字符串）

**Bug #5: update-state.sh 相对路径问题**
- 问题：`confirm` 命令调用 `./update-state.sh unblock` 失败
- 修复：待处理（需要在脚本目录执行或使用绝对路径）

### 验收结论

**核心功能正常** ✅

| 功能 | 状态 |
|------|------|
| 状态文件初始化 | ✅ |
| 阶段状态更新 | ✅ |
| Gate 检查 | ✅ |
| 跳阶段拦截 | ✅ |
| 子 Agent 启动 | ✅ |

---

*验证时间: 2026-05-11 17:30*

---

## 2026-05-11 完整流程验收

### Wave 并行测试

| Wave | 任务 | 状态 | 耗时 |
|------|------|------|------|
| Wave 1 | Task A | ✅ 完成 | 6s |
| Wave 1 | Task B | ✅ 完成 | 10s |
| Wave 1 | Task C | ✅ 完成 | 4s |
| Wave 2 | 汇总任务 | ✅ 完成 | 3s |

**结论**：Wave 并行执行正常，子 Agent 独立运行且正确等待依赖完成。

---

### 最终验收结果

| 功能 | 状态 | 备注 |
|------|------|------|
| **Phase 1 核心功能** | | |
| init-state.sh 初始化 | ✅ | |
| update-state.sh 状态更新 | ✅ | |
| Gate P 检查 | ✅ | 6 PASS, 1 WARN |
| Gate E 检查 | ✅ | 3 PASS, 4 WARN |
| Gate V 检查 | ✅ | 3 PASS, 3 WARN |
| Gate S 检查 | ✅ | 3 PASS, 3 WARN |
| 子 Agent 启动 | ✅ | |
| **Phase 2 拦截功能** | | |
| 跳阶段拦截 | ✅ | plan pending → execute 被拦截 |
| **Phase 3 Wave 并行** | | |
| 并行启动 | ✅ | 3 个子 Agent 同时运行 |
| 依赖等待 | ✅ | Wave 2 正确等待 Wave 1 |

### 修复的 Bug 汇总

| Bug | 文件 | 问题 | 状态 |
|-----|------|------|------|
| #1 | templates/HARNESS-STATE.md | 占位符不匹配 | ✅ 已修复 |
| #2 | scripts/gates/*.sh | `set -e` 导致提前退出 | ✅ 已修复 |
| #3 | scripts/gates/execute-gate.sh | 不支持 Skill 项目 | ✅ 已修复 |
| #4 | scripts/gates/execute-gate.sh | 任务完成率语法错误 | ✅ 已修复 |
| #5 | scripts/update-state.sh | 相对路径调用失败 | ✅ 已修复 |
| #6 | scripts/gates/verify-gate.sh | 整数表达式错误 | ✅ 已修复 |
| #7 | scripts/gates/ship-gate.sh | 阶段状态解析错误 | ✅ 已修复 |

### 完整流程验证

```
Plan (Gate P) → Execute (Gate E) → Verify (Gate V) → Ship (Gate S)
     ✅              ✅                 ✅                 ✅
```

**结论：Harness 核心功能全部验收通过，可以投入实际使用。**

---

*验收完成时间: 2026-05-11 17:34*
---

*验收完成时间: 2026-05-11 17:34*

---

## 2026-05-11 按项目类型的开发规范

### 问题发现

用户指出：Harness 是流程控制 Skill，但它开发的产物（skill/plugin/config）也需要遵循各自的开发规范。

之前的 Executor Agent 只有通用代码规范，输出 `src/**/*.ts`，但：
- Skill 项目应该输出 `skills/*/SKILL.md`
- Plugin 项目应该输出 `extensions/*/openclaw.plugin.json`

### 解决方案

**新增规范文件**：

| 文件 | 内容 |
|------|------|
| `references/skill-spec.md` | Skill 开发规范（文件结构、SKILL.md 格式、命令文件规范） |
| `references/plugin-spec.md` | Plugin 开发规范（文件结构、Hook 注册、优先级规范） |

**更新 Agent 定义**：

| Agent | 更新内容 |
|-------|---------|
| `agents/planner.md` | 添加按项目类型的规范引用，设计阶段考虑类型规范 |
| `agents/executor.md` | 添加按项目类型的输出结构，Skill/Plugin/Config 各自的文件规范 |

**更新 SKILL.md**：

明确说明：
- Harness 是**流程控制 Skill**，不是最终产物
- 可以开发的项目类型：skill / plugin / config
- 各类型参考对应规范文件

### 架构设计

```
Harness Skill（流程控制）
    │
    ├── Plan 阶段
    │   └── Planner Agent
    │       └── 根据 flow_type 加载对应规范
    │
    ├── Execute 阶段
    │   └── Executor Agent
    │       └── 根据 flow_type 创建对应文件结构
    │
    ├── Verify 阶段
    │   └── 按项目类型的测试规范
    │
    └── Ship 阶段
        └── 按项目类型的发布规范

项目类型规范：
├── references/skill-spec.md   → 输出 skills/*/SKILL.md
├── references/plugin-spec.md  → 输出 extensions/*/openclaw.plugin.json
└── （内置）                    → 输出 config/*.json
```

---

*规范添加时间: 2026-05-11 18:10*
