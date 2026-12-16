# 记忆系统演进记录（Memory System Notes）

> memory-tdai 分层记忆系统（L0→L1→L2→L3）架构演进与决策沉淀，跨会话复用。
> 归档于 workspace/docs/，与 SECURITY-NOTES.md 并列（安全类记录在彼）。

---

## 2026-08-14 L2 heat 时间曲线降权（半衰期 15 天）

### 背景 / 动机

- **heat 语义缺陷**：L2 场景 heat 是累计命中次数（新建=1 / UPDATE +1 / MERGE sum+1），**只涨不降** → 马太效应盲区
- 高热度场景（记忆系统 368）永远压过低热度场景（文件发送 27），即便后者近期持续活跃
- 目标：让 heat 反映**近期活跃度**，活跃场景能动态挑战"久未更新的高热场景"进入 L2 top-3

### 决策（非侵入式）

- **读取端半衰期衰减**，不动 heat 存储、不动 Scene Navigation 展示（heat 原值保留语义="累计命中数"）
- 公式：`score = heat * 0.5^(ageDays / halfLife)`，`halfLife = 15` 天（用户确认）
- 保留**关键词加权 +50 兜底**：heat 被衰减压没时，userText 精准命中 summary/文件名仍可进 top-3
- 半衰期 15 天 = 激进档：停止更新 15 天减半、30 天剩 1/4，近期活跃场景自然上位
- **关键发现**：`temporalDecay.l2Lambda` 原为"配置了但未接线"的哑配置（getTemporalDecayParams 有 l2 case，但 extractL2FromSceneBlocks 排序从未调用）→ 本次将其升级为半衰期曲线接线

### 实现

| 文件 | 改动 |
|------|------|
| `config.ts` | `temporalDecay.l2HeatHalfLifeDays` 字段 + 默认 15 |
| `auto-recall.ts` | 新增导出纯函数 `applyHeatDecay` + `extractL2FromSceneBlocks` 排序接线 + performAutoRecall 传参 |
| `auto-recall.test.ts` | 新增 2 测试（applyHeatDecay 数学 / fresh 击败 stale 的 top-K 选择） |

### 验证（实证闭环）

- 2 个新测试通过；基线对比零回归（改动前 13 fail/10 pass → 改动后 11 fail/12 pass，差值恰为我的 2 新测试）
- Gateway 重启生效（PID 1080649 @ 10:38），recall 正常执行（appendSystemContext=8020 chars）
- 真实数据冒烟（复刻 applyHeatDecay on scene_index.json）：
  - top-3 不变（记忆系统 371.6 / AI协作 326.7 / 用户偏好 244.0——三大高热场景恰好 8/13 全更新）
  - 但老场景权重已崩塌：架构方案分析 197→125、知识管理 47→11、代码版本管理 5→0.1
- **机制是动态消长**：任何场景停止更新 15-30 天就会被活跃场景自然超越 → 马太效应盲区显著缓解

### 连带清理：测试滞后于架构演进

- 11 个预存测试失败，改动前后完全一致（非本次引入）
- 根因实证：失败测试全部 mock `performAutoRecall` 的**旧行为**——注入 `<relevant-memories>` / `<scene-navigation>` / L1 多策略检索
- 架构现状：L1 检索已移给 **Optimizer 插件**；`generateSceneNavigation` 仅被 scene-extractor/persona-generator 用于**写回 persona**，不参与运行时注入
- 处理：**删除 11 个过时测试**（AR-01 三 / AR-02 二 / AR-04 四 / edge cases 二），保留 12 个有效测试 → **全绿**
- 文件头注释已同步反映当前测试范围

### ⚠️ 风险待办（本次未做，待评估）

- **`searchMemories` 多策略检索链（auto-recall.ts 306 行后约 500 行）已是死代码**：
  - `grep searchMemories` 确认**无任何调用方**（仅 auto-recall.ts 内部定义）
  - `applyTemporalDecay` 的 L1/QA/orphan/FTS 分支均走不到（performAutoRecall 只做 L3 persona + L2 profile + 固定 QA）
- **清理有风险**：涉及大段代码 + 需先确认 Optimizer 插件的 L1 检索入口是否独立（避免误删仍在使用的逻辑）
- **决策**：暂不动，先沉淀归档；后续作为独立任务——先 grep Optimizer 检索实现，确认无引用后评估删除或改造复用
- 备选方向：若 Optimizer 未复用此链，可删；若有意复用，可提取为共享模块（职责分离）

---

## 2026-08-15 新闻简报 cron 任务模型漂移修复

### 背景 / 现象

- 用户反馈：2026-08-15 09:00 新闻简报质量比 08-14 明显简洁，要求恢复 08-14 质量
- 08-14 简报：deepseek-v4-flash，输出含「互联网科技 / 经济商业 / AI大模型」三大板块，每板块有「新闻要点 + 趋势分析 + 从业者建议」
- 08-15 简报：kimi-k2.7-code，输出变成「天气 + 市场速览 + 今日焦点 bullet list」，无深度分析

### 根因

- `openclaw.json` 中 `agents.defaults.model.primary` 在 **2026-08-14 09:07** 从 `deepseek-v4-flash` 切换为 `kimi-k2.7-code`
- 08-14 09:00 简报跑在切换前，08-15 09:00 简报跑在切换后
- cron 任务 `31b78fab-ebe2-48bd-a819-e94d2405313b` 的 payload 原本只有 `"执行新闻简报任务"`，未指定输出格式，也未固定模型
- 模型切换后，新模型将同一指令理解成了「消费者速览版」

### 修复（非侵入式）

- 备份：`/root/.openclaw/cron/jobs.json.20260815.bak`
- 修改文件：`/root/.openclaw/cron/jobs.json`
- 为该 cron 任务增加 `payload.model = "arkcode/deepseek-v4-flash"` 覆盖
- 将 payload.message 替换为带明确格式约束的 prompt：
  - 必须输出三大板块
  - 每板块含新闻要点、趋势分析、从业者建议
  - 最后一句总结
  - 明确要求与 08-14 质量一致，禁止简化为要点清单
- 不动默认模型 `kimi-k2.7-code`，仅对新闻简报单个任务做模型覆盖

### 验证

- `jobs.json` 中已确认 `payload.model` 与更新后的 `payload.message` 持久化
- 下次运行：2026-08-16 09:00
- 回滚方案：用备份文件覆盖 `/root/.openclaw/cron/jobs.json` 即可

---

## 2026-08-15 主模型切换为 deepseek-v4-flash（新闻 cron 跟随主配置）

### 背景

- 08-15 上午已将新闻简报 cron 单独固定到 `deepseek-v4-flash` 以恢复 08-14 质量
- 用户后续决定：直接把**主模型**切到 `deepseek-v4-flash`，cron 任务回退使用默认配置，不再单独覆盖

### 修改

- `/root/.openclaw/openclaw.json`：
  - `agents.defaults.model.primary`：`arkcode/kimi-k2.7-code` → `arkcode/deepseek-v4-flash`
  - `agents.defaults.imageModel`：`arkcode/kimi-k2.7-code` → `arkcode/deepseek-v4-flash`
- `/root/.openclaw/cron/jobs.json`：
  - 移除新闻简报 cron 任务的 `payload.model` 字段
  - 保留格式约束 prompt
  - description 更新为「跟随主模型」

### 未改动

- `context-optimizer` 插件仍显式使用 `arkcode/kimi-k2.7-code`（插件级独立配置，未纳入本次调整）

### 验证

- `openclaw.json` 中 `primary` 与 `imageModel` 已确认更新
- `jobs.json` 中新闻 cron 已无 `payload.model`
- 备份文件：`openclaw.json.20260815.bak`、`jobs.json.20260815.v2.bak`

### 待确认

- 主模型切换后，Gateway 是否需要重启才能对所有新 session 生效？当前未重启，仅确认配置文件已更新
- 如需重启 Gateway 使配置完全生效，需单独向用户申请批准（参见 USER.md 系统操作规则）
