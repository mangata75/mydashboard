# DeepSeek Harness 架构分析 + 我们系统改造记录

> 创建：2026-08-16 ｜ 作者：黄思超 + OpenClaw ｜ 性质：架构研究 + 改造实施记录（根因可追溯）
> 关联：dsh（deepseek-ai/deepseek-harness）8/13 开源；本系统 OpenClaw 2026.3.24

---

## 一、背景

用户要求研究 GitHub 开源的 DeepSeek Harness（dsh），分析其架构与技术突破，评估我们系统能否改造为类似架构、改动量多大。经调研、勘察、改造实施后，形成本记录。

---

## 二、DeepSeek Harness（dsh）架构与技术突破

**仓库**：`deepseek-ai/deepseek-harness`（MIT，TypeScript/Node.js，v0.1 developer preview，官方明示会有破坏性变更）
**核心思想**：**"Everything is a Plugin"——无特权核心，所有组件（模型适配器、工具注册表、会话日志、Agent 循环、沙箱、存储、调度、UI）都是可替换插件**。

### 2.1 六大技术突破

| # | 突破 | 机制 |
|---|------|------|
| 1 | **可逆插件效应** | 基于 Cordis 元框架（《A Programming Paradigm for Spatiotemporal Composability》），插件卸载时注册项自动 unwind |
| 2 | **无特权核心** | Profile→Bundle→Patch 分层组合，扩展=在旁边挂插件；任何一行可被 patch 覆盖，不 fork 源码 |
| 3 | **事件源会话日志** | append-only SessionEvent 日志是唯一事实源；硬不变量 "model-visible means logged" |
| 4 | **能力接缝（Seam）** | 服务定义+Provider+Consumer 三元组；换 provider 连实现一起搬走 |
| 5 | **事件瀑布扩展点** | agent/pre-step、agent/request、llm/stream、tools/pre-execute/execute/post-execute，带 next() 委托 |
| 6 | **模型无关** | 模型只是插件，DeepSeek/Anthropic/OpenAI/Ollama 通吃 |

### 2.2 三大核心子系统的精确机制（深挖）

**① Agent 生命周期**：Agent 是"活句柄"，所有输入走 Inbox。四种投递等级：
- `send`（通用）/ `followup`（排入 next-turn）/ `steer`（排入 next-step，中途纠正）/ `inject`（注入上下文不唤醒）
- 取消模型：`cancel(cause)`，cause 是 TS 强制的 `user|parent|hook|disposed`；持久化日志只记 `{kind:'aborted'}`，不污染终止结果
- AgentHandle 所有权：provider 是结构所有者，卸载时 stop+drain 它创建的句柄

**② Tool 执行管线（8 阶段，全程事件化）**：
```
model → tool/call(执行前落日志!) → presentCall → [pre-execute 瀑布]
      → [monotonic guards 不可重排] → [approval 一次性] → [execute 瀑布]
      → [tool 本体] → [fsGate] → [工具自有 session 事件] → [post-execute 瀑布]
      → [normalize] → [finalizeContent] → [tools/result] → [tool/result 落日志]
      → [additionalContexts FIFO] → presentResult
```
- 三个设计决策：①`tool/call` 执行前落日志（意图不可抵赖）②瀑布 vs 守卫分离（硬策略用 guard 不可被重排）③Code Mode 子调用走同一管线、call/result 相邻

**③ Session 事件源日志**："model-visible means logged" 是运行时强断言。
- 事件类型 merge-extensible（TS 声明合并），3 种 surface 事件（user/message、assistant/message、tool/result）构成模型可见面
- **压缩=surface replace shadow**（不是删日志，新摘要 shadow 掉旧范围，原文仍在）
- 未知事件带 `ignorable?` 标记：无标记则读者必须拒绝重建（防静默恢复被掏空的会话）
- `request/header` 完整请求信封可 `foldRequestHeader()` 重建

---

## 三、我们系统（OpenClaw 2026.3.24）现状对照

**OpenClaw**：MIT/TS，**单体打包**（dist 数千 chunk），多渠道消息网关（钉钉/Telegram/QQ…）。插件系统：`openclaw.plugin.json` + hooks（26 个官方 PluginHookName）。

### 3.1 关键对照（哪些已有、哪些缺失）

| dsh 机制 | OpenClaw 现状 | 差距 |
|----------|--------------|------|
| tools/pre-execute 瀑布 | before_tool_call hook | 有雏形，无 next() 委托/无守卫瀑布分层 |
| 单调守卫不可重排 | priority 数值 | 数值是软的 |
| 事件源会话日志 | 无（只有 config-audit + memory） | **完全缺失** |
| 工具调用审计 | **无**（config-audit 只记配置写入） | **空白（已补）** |
| 模型可见即记录 | 无（已通过 llm_input 补） | 已补 |
| 插件卸载可逆 | 无 unwind 语义 | 缺失 |
| Agent 循环可换 | 单体核心 | **不可换（也不需要）** |

### 3.2 改造可行性结论（三条路）

| 路线 | 是什么 | 改动量 | 结论 |
|------|--------|--------|------|
| A. 全量重写 | OpenClaw 重构成 dsh 架构 | 重写 100% | ❌ 否决：违背"不改源码"铁律、毁渠道生态、dsh 才 3 天龄 |
| B. 局部吸收理念 | 插件层+数据层做"穷人版 dsh" | 只动自己插件 | ✅ 已执行 |
| C. 并行部署 dsh | dsh 当 coding harness | 零改动 | ✅ 备选（未执行） |

**核心判断**：OpenClaw 是"多渠道消息网关"，dsh 是"单用户 coding harness"，DNA 不同。不值得为架构而重写；真正值得吸收的是**事件源日志思想**（根因可追溯信仰）。

---

## 四、实际改造实施记录（2026-08-16）

### 波次 1（基础层）✅ 100%

**P0-1 audit-trail-plugin（新建）** ✅ 生产验证
- append-only 审计账本（穷人版事件源）：`workspace/memory/audit/YYYY-MM-DD.jsonl` + SUMMARY.md
- 6 hooks：before_tool_call（tool/call 执行前落账）/ after_tool_call（tool/result）/ before_prompt_build / before_compaction / after_compaction / gateway_start
- 关键：参数脱敏（apiKey=[REDACTED]）、单例防重、失败不阻塞、权限 0600
- 验证：自检 11/11 + mock 17/17 + 生产注册确认

**P0-2 recovery 双源校验** ✅ 生产验证
- recovery-plugin gateway_start 追加 auditCrossCheck：账本↔SESSION-STATE.md 交叉校验，不一致才告警
- 兼容：不改 sendRestartNotification 原逻辑；账本缺失自动降级
- 验证：9/9（readSessionStatus 兼容两种格式 + 一致性矩阵）

**+ parseSessionState bug 根治** ✅ 生产验证
- 既有 bug：正则只认 `**Status:**`（冒号在星号内），真实文件是 `**Status**:`（冒号在星号外）→ 永远返回 IDLE
- 修复：`||` 双正则兼容两种格式；依赖排查确认无活跃调用方，零影响
- 教训：第一次改成正则不兼容旧格式，是 12/12 测试里的 2 个失败用例抓住的（自测价值实证）

### 波次 2（效率层）✅ 两个 P1 完成

**P1-1 压缩可回溯** ✅（mock 16/16，等真实压缩触发实战）
- context-optimizer 摘要产物加 source 指针：`【压缩溯源】来源文件/历史压缩条数/保留轮次/原token/压缩时间/原文保留声明`
- 不动任何精简逻辑；不写账本（避免与 audit-trail 重复）
- **关键发现**：OpenClaw 压缩是"溢出驱动"（context overflow 才压缩），不是阈值驱动；compression.db 至今 0 行（从未真实压缩）→ 等真实 overflow 时 source 指针首次实战

**P1-2 请求注入留痕** ✅ 生产验证
- audit-trail v0.2：新增 `llm_input` hook（记录完整输入 + 注入块分析）+ `tool_result_persist` hook（记忆工具结果截断，默认关）
- **llm_input = "model-visible means logged" 终极落点**：记录模型最终看到的 systemPrompt 组成（含 OpenClaw 核心注入的 <relevant-memories>，验证通用性）
- 生产实测：`<user-persona>1896 + <user-profile-lite>1025 + <recent-conversation>4433 + <memory-tools-guide>284 + <relevant-memories>523` 字符

### 兼容性四原则（贯穿所有改造）
1. 不影响旧功能：只读 hook 参数、只写新文件；截断默认关
2. 新旧不重复：先勘察确认空白再补；config-audit 不碰；与 L0 记忆划清"操作视图/记忆视图"
3. 架构兼容：只用官方 hook；不耦合现有插件；返回结构不变
4. 自测可靠：每项 mock 验证 + 生产重启验证 + 回归检查

### 重启记录（4 次，全部授权+restart-reason）
1. 18:16 P0-1 → 2. 18:29 P0-2 → 3. 18:42 bug 修复 → 4. 19:43 P1-2

---

## 五、剩余工作

### 波次 3（架构层）✅ 完成
- **P2-1 插件注册可逆契约**：✅ 校验脚本 plugins-audit.js + 基线盘点（16 插件 hooks 全量可查）+ 7 个清单补齐（清单与代码不一致 7/16→0/16）
- **P2-2 守卫/瀑布分层**：✅ harness-guard 阶段顺序配置化（phaseOrder 守卫清单，默认=原行为，非法回退，priority:100 保留）；硬策略 validateTransition vs 软扩展 priority 机制分离
- **P2-3 健康检查格式不变量**：✅ health-check-plugin.sh 新增检查 7（数据格式不变量）：审计账本/log-errors-history/memory L0/SESSION-STATE 格式完整性，损坏行显式告警（对应 dsh ignorable? 思想，杜绝静默吞错）

### 备选
- P1-1 真实压缩触发时验证 source 指针（观察账本 request/compact）
- 路线 C 并行部署 dsh（如需 coding harness）
- 安全 CRITICAL 2 个（device auth 禁用、配置 644）建议优先修
- OpenClaw 升级 2026.3.24→2026.7.1-2（建议改造完成后做）

---

## 六、总结

dsh 没给我们任何"要重写"的理由，但给了 6 张"治老毛病"的药方。最有价值的吸收：**事件源日志思想**——落地为 audit-trail-plugin（工具调用先落账 + llm_input 模型可见即记录 + 压缩可回溯 source 指针）。全部在插件层完成，一个没碰 OpenClaw 核心，符合"不改源码"铁律。
