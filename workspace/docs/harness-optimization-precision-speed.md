# Harness 精准度 + 速度优化方案（对标 skill + Codex/Hermes 源码）

> **版本**: v1.0 · **日期**: 2026-08-26 · **作者**: 小思
> **素材来源**:
> - Skill: `hermes-agent-main/skills/autonomous-ai-agents/`（codex / claude-code / hermes-agent 三版，1729 行）
> - 源码: `/root/projects/codex`（Codex Rust 全量）、`/root/hermes-agent-main`（Hermes Python 全量）
> - 真相源: `docs/ARCHITECTURE.md` v3.0
> **性质**: 只读分析方案，未改任何生产代码/配置/插件。落地项均需逐项拍板。

---

## 0. Skill 实操带来的 5 个"新思路"（核心结论先行）

`autonomous-ai-agents` skill 的核心是**多 agent 编排 / 并行工作流 / 任务委托**。实操后提炼出 5 个直击我们 harness 的思路：

| # | 新思路 | 来源 | 对我们的启发 |
|---|---|---|---|
| N1 | **"绝不破坏 prompt caching"是速度第一性原理** | Hermes 铁律（contributor 文档） | 我们 `before_prompt_build` 有 **6 个插件**在注入上下文。若每次注入导致 system prompt 变化，等于每次全量重算前缀缓存（deepseek prefix caching 失效）→ 隐藏延迟+成本黑洞。**需实证** |
| N2 | **上下文健康水位 70%/85% 是精准度红线** | Claude skill（/context 说明） | "AI 输出质量在 >70% 可测下降、>85% 幻觉风险激增"。我们目前"内存超限被动 compaction"，等于长期在 85%+ 低精度区运行。改主动 ~70% 预警 = 直接提精准度 |
| N3 | **压缩不是"摘要"而是"checkpoint handoff"** | Codex `compact.rs` 模板 | 压缩产物需含**四要素**：当前进度+关键决策 / 重要上下文约束 / 待办+明确下一步 / 关键数据引用。我们 recovery-plugin 只做 `<summary>` 检测+恢复，压缩内容结构未对齐 → 续接精度有提升空间 |
| N4 | **目标预算（token_budget）机制** | Codex `goals.rs`（ThreadGoal） | 给长任务/子代理设 token 预算，耗尽时注入"收尾提示"（budget_limit_prompt）而非硬断 → 防目标漂移 + 控成本 |
| N5 | **并行前提是"隔离"而非"协作"** | Codex worktree 并行 / Hermes spawn 模型 | git worktree 物理隔离 + 各 agent 独立 commit + 批量合并，比共享上下文协作**简单可靠得多**（契合极简收敛）。我们 subagent-optimizer 的"推测执行"应朝此方向评估 |

---

## 1. 精准度优化点（对标矩阵）

| # | 优化点 | 借鉴来源 | 落地层 | 成本 | 风险 | 收益 | 建议 |
|---|---|---|---|---|---|---|---|
| P1 | **上下文水位预警**：`before_prompt_build` 注入"当前上下文占用 + 建议 compact"，~70% 预警 / 85% 强提示 | Claude skill `/context` 阈值 | recovery-plugin 或新轻量逻辑（守护层） | 低 | 低（注入一行文本，可回退） | **高**：直接把被动压缩改主动，规避低精度区运行 | ★ A级，先做 |
| P2 | **压缩内容对齐四要素**：压缩/恢复注入模板改为 checkpoint handoff 结构（进度+决策/约束/待办+引用） | Codex `compact.rs` | recovery-plugin 恢复注入 | 低 | 低 | **高**：直接提升压缩后任务续接精度 | ★ A级，先做 |
| P3 | **任务 token 预算**：长任务/子代理设 budget，耗尽注入收尾提示 | Codex `goals.rs` | subagent-optimizer（若启用）/ 文档级 SOP | 中 | 中（需防误杀） | 中高：防目标漂移+控成本 | B级，验证后落地 |
| P4 | **结构化输出 schema**：对工具结果/记忆写入启用 JSON Schema 校验 | Claude `--json-schema` | 守护层插件 | 中 | 低 | 中：减少解析错误 | B级 |
| P5 | **工具权限精细白名单**：`Bash(git*)` 粒度（harness-guard 增强） | Claude `--allowedTools` | harness-guard-plugin | 低中 | 低 | 中：精准+安全 | B级（与既有安全敞口并看） |

## 2. 速度优化点（对标矩阵）

| # | 优化点 | 借鉴来源 | 落地层 | 成本 | 风险 | 收益 | 建议 |
|---|---|---|---|---|---|---|---|
| S1 | **prompt caching 纪律实证**：检查 6 个 `before_prompt_build` 插件是否每次注入不同内容（破坏缓存） | Hermes 铁律 | 只读审计，暂不改 | 极低 | 无 | **潜在高**：若确认破坏缓存，修复可显著降延迟+成本 | ★ 先实证（Step 3 已列探针） |
| S2 | **任务分级模型路由**：简单任务走 flash、复杂任务走强模型（类似 `smart_model_routing`） | Hermes config / Claude `--fallback-model` | 配置级 | 低 | 低 | 中高：速度+成本双优化 | A级，配置即可试 |
| S3 | **主动压缩阈值**：Hermes 在 50%（threshold 0.50）触发，我们拖到超限才被动压 | Hermes `compression.threshold` | 配置/插件 | 低 | 低 | 中：80% 以下压缩产出更少废 token | 与 P1 合并实施 |
| S4 | **并行 worktree 模式**：多 agent 物理隔离并行（git worktree） | Codex / Claude `--worktree` | subagent-optimizer 扩展 | 高（工程量） | 中 | 高（批量任务） | C级，延后/单独立项 |
| S5 | **快速路径（类 bare）**：定时任务（health-check/task-runner）精简启动，跳过不必要插件 | Claude `--bare` | 配置/脚本 | 中 | 低 | 低中（定时任务非实时） | C级，评估后定 |
| S6 | **pipe input**：已知内容直接管道注入，减少工具往返 | Claude skill | 文档级 SOP | 极低 | 无 | 低中 | 顺手规范进 SOP |

---

## 3. 推荐落地路径（增量、可回退）

**第一步（本轮建议，纯只读/极低风险）**
1. **S1 实证**：审计 6 个 `before_prompt_build` 插件的注入内容是否稳定（决定 S1 是否成立 + 是否影响 P1 实现方式）
2. 产出本方案后由你拍板 A 级项（P1 / P2 / S2）是否实施

**第二步（A 级，低成本高收益）**
- P1 上下文水位预警 + S3 主动压缩阈值（合并做）
- P2 压缩四要素结构
- S2 任务分级模型路由（配置级）

**第三步（B 级，验证后）**
- P3 token 预算 / P4 结构化输出 / P5 工具白名单

**延后（C 级，单独立项）**
- S4 并行 worktree / S5 bare 快速路径

---

## 4. 影响范围与回退

- **影响**：全部为守护层插件/配置改动（不触内核红线）；落地项均走"改前快照 → 改后 changelog → 授权重启"纪律
- **回退**：每项单点可回退（快照还原 + 白名单移除）
- **零丢数据**：压缩内容改造不碰 `compression-log.jsonl` 可回溯性，只改注入模板结构

## 5. 待拍板敞口

- [ ] S1 实证结果出来后，是否将"prompt caching 纪律"纳入守护插件校验项
- [ ] P1 主动压缩阈值设为多少（参考 70% 预警 / 85% 强提示，或对齐 Hermes 50%）
- [ ] S2 复杂任务用哪个强模型（成本受订阅锁价约束）
- [ ] S4 并行 worktree 是否立项（工程量高，建议单独评估）
