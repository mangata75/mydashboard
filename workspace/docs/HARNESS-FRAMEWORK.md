# Agent Dev Harness 完整框架设计

> 版本: v1.0  
> 日期: 2026-05-09  
> 作者: 小思 (AI Assistant)

---

## 一、整体架构

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                        Agent Development Harness v1.0                          │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                 │
│  ┌─────────────┐     ┌──────────────────┐     ┌─────────────────────────────┐  │
│  │  用户输入    │────▶│  拦截层           │────▶│  执行层                      │  │
│  └─────────────┘     │  harness-guard    │     │                             │  │
│                      │  -plugin          │     │  ┌───────────────────────┐  │  │
│                      │                   │     │  │ Plan Agent            │  │  │
│                      │  before_dispatch  │     │  │ - 需求分析            │  │  │
│                      │  Hook             │     │  │ - 架构设计            │  │  │
│                      │                   │     │  │ - 决策记录            │  │  │
│                      │  检查状态文件      │     │  └───────────────────────┘  │  │
│                      │  验证阶段转换      │     │                             │  │
│                      │                   │     │  ┌───────────────────────┐  │  │
│                      │  ✓ 允许           │     │  │ Execute Agent         │  │  │
│                      │  ✗ 阻止+错误消息   │     │  │ - 代码实现            │  │  │
│                      └──────────────────┘     │  │ - 单元测试            │  │  │
│                                │               │  └───────────────────────┘  │  │
│                                │               │                             │  │
│                                ▼               │  ┌───────────────────────┐  │  │
│                      ┌──────────────────┐     │  │ Verify Agent          │  │  │
│                      │  状态管理层       │     │  │ - 集成测试            │  │  │
│                      │  HARNESS-STATE.md │     │  │ - 性能测试            │  │  │
│                      │  - 当前阶段       │     │  └───────────────────────┘  │  │
│                      │  - 阶段状态       │     │                             │  │
│                      │  - 决策文件       │     │  ┌───────────────────────┐  │  │
│                      │  - 产物清单       │     │  │ Ship Agent            │  │  │
│                      └──────────────────┘     │  │ - 部署发布            │  │  │
│                                │               │  │ - 变更记录            │  │  │
│                                │               │  └───────────────────────┘  │  │
│                                ▼               └─────────────────────────────┘  │
│                      ┌──────────────────┐                                      │
│                      │  决策追溯层       │                                      │
│                      │  DECISIONS.md     │                                      │
│                      │  - D-ID          │                                      │
│                      │  - 决策内容       │                                      │
│                      │  - 理由           │                                      │
│                      │  - 影响           │                                      │
│                      └──────────────────┘                                      │
│                                                                                 │
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

## 二、四阶段流程

### 阶段定义

| 阶段 | 命令 | 功能 | 输出 |
|------|------|------|------|
| **Plan** | `/harness-plan` | 需求分析、架构设计 | HARNESS-STATE.md, plan-decisions.md, spec.md |
| **Execute** | `/harness-execute` | 代码实现、单元测试 | 源代码, execute-decisions.md, unit-tests |
| **Verify** | `/harness-verify` | 集成测试、性能测试 | 测试报告, verify-decisions.md |
| **Ship** | `/harness-ship` | 部署发布、变更记录 | 发布记录, ship-decisions.md |

### 阶段顺序

```
Plan → Execute → Verify → Ship
  │        │        │       │
  │        │        │       └─ 部署完成
  │        │        └─ 测试通过
  │        └─ 实现完成
  └─ 计划完成
```

---

## 三、拦截机制

### 拦截流程

```
用户输入
    │
    ▼
┌─────────────────────────────────────────────────────┐
│ before_dispatch Hook (harness-guard-plugin)         │
│                                                     │
│ 1. 检查是否为 /harness-* 命令                       │
│    ├─ 否 → return undefined (不拦截)               │
│    └─ 是 → 继续                                    │
│                                                     │
│ 2. 解析命令阶段                                     │
│    phase = command.replace("/harness-", "")        │
│                                                     │
│ 3. Plan 命令检查                                    │
│    ├─ 是 → return undefined (总是允许)              │
│    └─ 否 → 继续                                    │
│                                                     │
│ 4. 查找状态文件                                     │
│    ├─ 不存在 → return { handled: true, text: "错误" }│
│    └─ 存在 → 继续                                  │
│                                                     │
│ 5. 验证阶段转换                                     │
│    ├─ 前置阶段未完成 → return { handled: true, ... }│
│    ├─ 跳阶段 → return { handled: true, ... }       │
│    └─ 有效 → return undefined (允许)               │
│                                                     │
└─────────────────────────────────────────────────────┘
    │
    ├─ handled: true → 发送错误消息，流程终止
    │
    └─ handled: false/undefined → 继续 Agent 处理
```

### 验证规则

```typescript
const PHASE_ORDER = ["plan", "execute", "verify", "ship"];

function validateTransition(currentPhase, currentStatus, targetPhase) {
  // 规则 1: Plan 总是允许
  if (targetPhase === "plan") return { valid: true };
  
  // 规则 2: 前置阶段必须完成
  const targetIndex = PHASE_ORDER.indexOf(targetPhase);
  if (targetIndex > 0) {
    const prevPhase = PHASE_ORDER[targetIndex - 1];
    if (currentPhase !== prevPhase || currentStatus !== "completed") {
      return { valid: false, error: `请先完成 ${prevPhase} 阶段` };
    }
  }
  
  // 规则 3: 不能跳阶段
  const currentIndex = PHASE_ORDER.indexOf(currentPhase);
  if (targetIndex > currentIndex + 1) {
    return { valid: false, error: `不能跳过 ${PHASE_ORDER[currentIndex + 1]} 阶段` };
  }
  
  return { valid: true };
}
```

---

## 四、状态管理

### 状态文件结构

**文件**: `.harness/HARNESS-STATE.md`

```markdown
# HARNESS-STATE.md

## 基本信息
- project_name: my-project
- created_at: 2026-05-09T11:00:00+08:00
- updated_at: 2026-05-09T14:00:00+08:00

## 当前状态
- current_phase: execute
- phase_status: in_progress

## 阶段记录

### plan
- status: completed
- started_at: 2026-05-09T11:00:00+08:00
- completed_at: 2026-05-09T11:30:00+08:00
- decisions_file: decisions/plan-decisions.md
- artifacts:
  - docs/spec.md
  - docs/architecture.md

### execute
- status: in_progress
- started_at: 2026-05-09T11:30:00+08:00
- decisions_file: decisions/execute-decisions.md
- artifacts:
  - src/auth/login.ts
  - src/auth/middleware.ts
  - tests/auth.test.ts

### verify
- status: pending
- decisions_file: decisions/verify-decisions.md

### ship
- status: pending
- decisions_file: decisions/ship-decisions.md
```

### 状态定义

| 状态 | 说明 |
|------|------|
| `pending` | 等待开始 |
| `in_progress` | 进行中 |
| `completed` | 已完成 |
| `failed` | 失败 |

---

## 五、决策追溯

### 决策文件结构

**文件**: `decisions/plan-decisions.md`

```markdown
# Plan 阶段决策记录

## D001: 使用 JWT 认证
- **时间**: 2026-05-09T11:05:00+08:00
- **决策**: 使用 JWT (JSON Web Token) 进行用户认证
- **理由**: 
  - 无状态，易于扩展
  - 跨服务支持
  - 标准化，生态完善
- **影响**: 
  - 需要实现 token 刷新机制
  - 需要处理 token 黑名单
- **替代方案**: Session 认证（因扩展性差未采用）

## D002: 数据库选择 PostgreSQL
- **时间**: 2026-05-09T11:10:00+08:00
- **决策**: 使用 PostgreSQL 作为主数据库
- **理由**:
  - ACID 事务支持
  - JSON 字段支持（灵活 schema）
  - 开源免费
- **影响**:
  - 需要 Docker 环境部署
  - 需要设计迁移脚本
```

---

## 六、完整交互流程示例

### 场景: 完整开发流程

```
Step 1: Plan
─────────
用户: /harness-plan 实现用户登录功能

拦截层: 检测到 plan → 允许（Plan 总是允许）

Plan Agent:
  1. 分析需求
  2. 设计架构（API + 数据库 + 认证）
  3. 记录决策 D001-D003
  
创建文件:
  - .harness/HARNESS-STATE.md
  - decisions/plan-decisions.md
  - docs/login-spec.md

更新状态: current_phase=plan, status=completed

用户收到: ✅ Plan 阶段完成


Step 2: Execute
───────────────
用户: /harness-execute

拦截层:
  1. 检测到 execute
  2. 读取状态: current_phase=plan, status=completed
  3. 检查前置: plan.completed ✓
  4. 允许

Execute Agent:
  1. 实现登录 API
  2. 实现数据库模型
  3. 实现认证中间件
  4. 编写单元测试

更新状态: current_phase=execute, status=in_progress

用户收到: ✅ Execute 阶段进行中...

用户: /harness-execute 完成

更新状态: current_phase=execute, status=completed

用户收到: ✅ Execute 阶段完成


Step 3: Verify
───────────────
用户: /harness-verify

拦截层:
  1. 检测到 verify
  2. 读取状态: current_phase=execute, status=completed
  3. 检查前置: execute.completed ✓
  4. 允许

Verify Agent:
  1. 运行集成测试
  2. 运行性能测试
  3. 安全审计

更新状态: current_phase=verify, status=completed

用户收到: ✅ Verify 阶段完成


Step 4: Ship
─────────────
用户: /harness-ship

拦截层:
  1. 检测到 ship
  2. 读取状态: current_phase=verify, status=completed
  3. 检查前置: verify.completed ✓
  4. 允许

Ship Agent:
  1. 构建 Docker 镜像
  2. 部署到生产环境
  3. 更新变更日志

用户收到: ✅ Ship 阶段完成，版本 v1.2.0
```

---

## 七、错误处理

### 错误场景

| 场景 | 当前状态 | 命令 | 拦截结果 |
|------|----------|------|----------|
| 未初始化 | 无状态文件 | `/harness-execute` | ❌ Harness 未初始化，请先执行 /harness-plan |
| 跳阶段 | execute.in_progress | `/harness-ship` | ❌ 请先完成 verify 阶段 |
| 前置未完成 | plan.in_progress | `/harness-verify` | ❌ 请先完成 execute 阶段 |

### 错误消息格式

```
❌ {错误原因}

当前状态:
- 阶段: {current_phase}
- 状态: {phase_status}

建议: {修复建议}
```

---

## 八、辅助命令

| 命令 | 功能 | 拦截 |
|------|------|------|
| `/harness-status` | 查看当前状态 | 否 |
| `/harness-decision <内容>` | 添加决策记录 | 否 |
| `/harness-rollback [阶段]` | 回滚到指定阶段 | 否 |
| `/harness-abort` | 中止开发 | 否 |

---

## 九、文件结构

```
project/
├── .harness/
│   └── HARNESS-STATE.md      # 状态文件
├── decisions/
│   ├── plan-decisions.md     # Plan 决策
│   ├── execute-decisions.md  # Execute 决策
│   ├── verify-decisions.md   # Verify 决策
│   └── ship-decisions.md     # Ship 决策
├── docs/
│   ├── spec.md               # 需求规格
│   └── architecture.md       # 架构设计
├── src/                      # 源代码
└── tests/                    # 测试代码
```

---

## 十、技术实现

### harness-guard-plugin

**位置**: `/root/.openclaw/extensions/harness-guard-plugin/`

**核心文件**:
- `index.ts` - 插件入口，注册 before_dispatch Hook
- `src/guard.ts` - 拦截逻辑

**Hook 注册**:
```typescript
api.on("before_dispatch", async (event, ctx) => {
  return harnessGuard(event.content, { ... });
}, { priority: 100 });
```

**拦截返回**:
```typescript
// 允许执行
return undefined;

// 阻止执行
return { handled: true, text: "❌ 错误消息" };
```

---

## 十一、后续扩展

### 待实现功能

| 功能 | 优先级 | 状态 |
|------|--------|------|
| harness-guard-plugin 拦截 | P0 | ✅ 已完成 |
| HARNESS-STATE.md 自动生成 | P1 | ⏳ 待实现 |
| 决策追溯自动记录 | P1 | ⏳ 待实现 |
| 回滚机制 | P2 | ⏳ 待实现 |
| 归档清理 | P2 | ⏳ 待实现 |

---

*文档生成时间: 2026-05-09T15:10:00+08:00*
