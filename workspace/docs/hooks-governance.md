# Hook 治理规范（B1-2'）

> 2026-08-17 初版 + 2026-08-24 P3 更新。基于 gateway 官方 hook 分发源码实勘（`dist/pi-embedded-BaSvmUpW.js`）+ 插件注册方式盘点。
> 目的：建立插件间协作的**统一语法**，避免双重注入/越权注入类事故，替代原"自建 claims 注册表"方案（框架已内建等价物，勿重复造轮子）。

---

## 一、框架内建的三类 hook 分发模式

| 模式 | 实现 | 语义 | 适用 | 代表 hook |
|------|------|------|------|----------|
| **认领式** (claim) | `runClaimingHook`，first `{handled:true}` wins | 独占决策，后注册者被跳过 | 拦截命令、路由分发 | `before_dispatch`、`inbound_claim` |
| **修改式** (modify) | `runModifyingHook`，顺序执行 + 结果合并（`policy.shouldStop` 可短路） | 多插件协作改 prompt/模型 | **prompt 注入** | `before_prompt_build`、`before_model_resolve` |
| **观察式** (void) | `runVoidHook` → `fireAndForgetHook` | fire-and-forget，抛错不影响主流程 | 审计、预计算、异步任务 | `message_received`、`subagent_*`、`tool_result_persist` |

**短路日志特征**：`decided by {pluginId} (priority={priority}); skipping remaining handlers`

---

## 二、选择规则（写新插件/hook 前对照）

1. **要注入内容进 prompt** → `before_prompt_build`，返回 `{ appendSystemContext }`（合并语义，谁都可以加，互不覆盖）。
2. **要独占决策 / 拦截** → 认领式 hook（`before_dispatch`/`inbound_claim`），返回 `{ handled: true }`。⚠️ 返回 `{handled:true}` 会吞消息直接回复，**预注入类逻辑严禁挂这里**（B3-1 教训：挂 `message_received` 观察式）。
3. **只读监听 / 审计 / 预计算** → 观察式 hook（fire-and-forget，天然不阻塞）。
4. **注册时声明 `priority`**：高优先级先执行。注入顺序敏感时显式声明，不要依赖默认。
5. **框架级熔断**：某插件不应改 prompt 时，用配置 `plugins.entries.<id>.hooks.allowPromptInjection: false`（官方语义：block `before_prompt_build` 且忽略 prompt 修改字段）——**不要**靠"插件内部软开关"（可被插件作者绕过）。

---

## 三、当前插件 hook 归属（2026-08-17 盘点）

| 插件 | 注册 hook | 模式 | 用途 | 是否注入 prompt |
|------|----------|------|------|----------------|
| memory-tdai | `before_prompt_build` | modify | auto-recall（persona/L2/最新QA）+ 任务编排 | ✅ 合法注入 |
| memory-tdai-optimizer | `message_received` + `before_prompt_build` | void + modify | B3-1 召回预计算 + 缓存注入 | ✅ 合法注入（从缓存取） |
| context-optimizer | ~~`before_prompt_build` + `session_before_compact`~~ | modify | **已停用（2026-08-24，从 allow 白名单移除）** | — |
| audit-trail-plugin | `before/after_tool_call`、`before_prompt_build`、`before/after_compaction`、`llm_input`、`tool_result_persist`、`gateway_start` | 观察式为主 | 审计账本 + P1-2 截断 | ❌ 不注入 |
| recovery-plugin | `session_before_compact` 等 | modify | 双源校验 | ❌ |
| session-mode-plugin | `before_dispatch`（认领式） | claim | 拦 `/mode` 命令 | ✅ 正确用法示范 |
| harness-guard | `before_dispatch` | claim | Harness 阶段顺序守卫（Plan→Execute→Verify→Ship） | ❌ |

---

## 四、当前注入链路（before_prompt_build 合并顺序）

```
用户消息
  → message_received        [optimizer] 异步预计算召回(不阻塞)
  → before_prompt_build     [memory-tdai] persona/L2/最新QA
                            [optimizer]   从缓存注入 <relevant-memories>(miss 则降级同步)
                            [context-optimizer] token 监控 + 异步精简启动
  → 模型
```

---

## 五、新增注入类插件的必查清单

- [ ] 用 `before_prompt_build` 返回 `appendSystemContext`（非直接改 `event.messages`）
- [ ] 需要独占决策时用认领式 hook，**并确认不吞消息**
- [ ] 声明 priority（若与既有注入者顺序相关）
- [ ] 无越权改 prompt 风险；若有，框架熔断 `allowPromptInjection: false` 兜底
- [ ] 会话隔离：subagent/temp/cron/memory-scene 会话按 `session-filter` 规则跳过（参照 `session-filter.ts` BUILTIN_MATCHERS）

---

*维护：小思。更新插件清单时同步更新第三节。*


---

## 四、钩子顺序分析（P3 补充，2026-08-24）

### before_prompt_build（6 个插件监听，modify 合并语义）
执行顺序由 priority 决定（高优先先执行），结果合并追加到 prompt：
`memory-tdai`(auto-recall) → `memory-tdai-optimizer`(缓存) → `session-mode`(模式注入) → `subagent-optimizer` → `audit-trail`(仅观察)

⚠️ 顺序敏感：记忆注入应最早（后续插件可基于记忆决策）；审计仅观察不注入，挂最后无影响。

### before_dispatch（4 个插件，claim 认领语义）
first `{handled:true}` wins：
`harness-guard`(阶段守卫) / `session-mode`(/mode 拦截) / `recovery`(恢复检查) / `memory-tdai-optimizer`

⚠️ 认领式 = 独占决策。若一个插件返回 handled，后续全部跳过。新增"拦截类"逻辑时必须确认不与既有认领冲突（否则被吞消息）。

### 重叠风险清单
- `before_prompt_build` ×6：**最高风险**——prompt 注入叠加，需保证各自注入独立（appendSystemContext 合并）
- `before_dispatch` ×4：认领冲突风险，改任何一个先查是否改变 handled 语义
- `agent_end` ×4：观察式，无风险
- `gateway_start` ×2：审计 + 恢复，无风险

### 修改纪律
1. 改任一插件钩子前：对照本表确认模式（claim/modify/void）+ 顺序
2. 新增注入类 → before_prompt_build；新增拦截类 → before_dispatch（**须测 handled 冲突**）
3. 纯监听/审计 → 观察式 hook，绝不拦截
