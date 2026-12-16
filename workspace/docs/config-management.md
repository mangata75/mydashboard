# config — 配置管理

> workspace 内的配置说明与变更记录（**脱敏**，不含任何密钥值）。
> 实际配置在 `~/.openclaw/openclaw.json`（含密钥，不进 git，见 `backup/config/README.md`）。

## 文件

- `openclaw-config-changelog.md` — 配置变更记录（改了什么 key、为什么）
- `heartbeat-protected.json` — 心跳保护相关配置（遗留，待确认用途）

## 当前配置关键结构（2026-08-24）

| 区块 | 说明 | 当前值（脱敏） |
|---|---|---|
| `models.mode` | 模型模式 | 托管 |
| `models.providers.arkcode` | Ark 模型提供商 | 启用 |
| `agents.defaults.model` | 默认模型 | arkcode 系列 |
| `agents.defaults.workspace` | 工作区 | `/root/.openclaw/workspace` |
| `agents.defaults.compaction` | 压缩策略 | 已配置 |
| `tools.profile` | 工具策略 | 已配置 |
| `channels.ddingtalk` | 钉钉通道 | 启用 |
| `plugins.entries.*` | 15 个插件 | 见插件总清单 |

## 规范

1. 改配置前：`cp ~/.openclaw/openclaw.json ~/.openclaw/backup/config/openclaw.json.snapshot-$(date +%Y%m%d-%H%M)`
2. 改配置后：本文件 changelog 追加一条（脱敏）
3. 验证：改完必须跑验证命令（`openclaw status` / 检查生效配置）
4. 重启 Gateway 前：先向思超汇报获批

# openclaw-config-changelog — 配置变更记录（脱敏）

> 记录 `~/.openclaw/openclaw.json` 的关键变更。**只记改了什么 key、为什么，不记密钥值。**
> 备份位置：`~/.openclaw/backup/config/`

## 2026-08-31 — 扩大上下文（用户确认：触发线 = 模型最大上下文 70%）

- **动作**：`agents.defaults.contextTokens` 200000 → **780000**
- **原因**：早上 3 次 compaction 过于频繁；deepseek-v4-flash 原生 1M 上下文，用户要求触发线 = 1M × 70% = 70 万 tokens
- **计算**：触发线 = contextTokens − reserveTokensFloor = 780000 − 80000 = **700000**（= 1M × 70%）
- **保留**：`compaction.mode=safeguard`、`reserveTokensFloor=80000`、qualityGuard 不变
- **备份**：`backup/config/openclaw.json.snapshot-20260831-1455`
- **状态**：✅ 配置已改 + JSON 验证通过；**待重启 Gateway 生效（需用户批准）**
- **风险提示**：78 万上下文每轮成本/延迟上升；若 ark 平台对单请求长度有限制需回落

---

## 2026-08-24 — 规范化改造（本次）

- **动作**：配置管理规范化
- **变更**：无功能变更（openclaw.json 本体未动）
- **新增**：配置快照机制、本 changelog、备份归拢
- **结果**：18 个 `.bak` 归拢到 `backup/config/`，建立快照基线 `snapshot-20260824-1130`

---

## 历史（由备份文件名反推，脱敏）

| 日期 | 变更内容 | 备份文件 |
|---|---|---|
| 2026-08-21 | 模型切换 → DeepSeek | `bak-20260821-deepseek` |
| 2026-08-21 | 模型切换 → Kimi | `bak-20260821-kimi` |
| 2026-08-18 | 上下文优化：900k 配置 | `bak-20260818-opt-900k` |
| 2026-08-18 | 上下文优化：禁用优化 | `bak-20260818-opt-disable` |
| 2026-08-18 | 上下文优化：ctx 恢复 | `bak-20260818-ctx-restore` |
| 2026-08-18 | 上下文优化：ctx 优化 / pre-force | `bak-ctx-opt` / `bak-pre-force` |
| 2026-08-18 | 模型切换 → DeepSeek | `bak-20260818-ds` |
| 2026-08-16 | 审计相关配置 | `bak-audit-20260816` |
| 2026-08-15 | 8-15 调整 | `openclaw.json.20260815.bak` |
| 2026-08-14 | 多次调整（kimi2.6 / kimi2.7 / 常规） | `bak-kimi2.6` / `bak-kimi2.7` / `bak`~`bak.4` |
| 2026-04-13 | 早期配置 | `openclaw.json.backup` |

## 教训（AGENTS.md 纪律）

- 模型切换、上下文优化反复调整 → 每次变更**必须**留快照 + 记 changelog + 验证生效
- 本 changelog 保证"改了不生效却不知为何"时可回溯

---

## 2026-08-26 修复记录（扫描 08-25 日志暴露问题）

| 项 | 问题 | 根因 | 修复 | 备份 | 状态 |
|---|---|---|---|---|---|
| 1 | recovery-plugin `gateway_stop` 抛 `TypeError: logger.warn is not a function` | `getLogger()` 只定义 info/error/debug，漏 `warn`；3 处 `logger.warn` 一旦触发必炸（08-25 18:52 配置变更重启时触发） | `getLogger()` 补 `warn` 方法（console.warn） | `backup/fix-20260826/recovery-plugin-index.js.*.bak` | 语法通过，**需重启生效** |
| 2 | 健康检查永远报"真实错误 0" | `log-analyzer.sh`: `real_errors=$(extract_real_errors)` 命令替换→子 shell，函数内全局变量 `REAL_ERROR_COUNT` 传不回父 shell | 改为直接调用 `extract_real_errors >/dev/null`，新增全局 `FILTERED_ERRORS` 传递 | `backup/fix-20260826/log-analyzer.sh.*.bak` | ✅ 实测 0→8 条（10 原始 - 2 噪音） |
| 3 | `.restart-reason.json` 8/18 旧文件残留 | 重启后未清理，导致下次 gateway_stop 误判"存在但缺字段" | 移除旧文件（已备份） | `backup/fix-20260826/restart-reason.removed-*.json` | ✅ |
| 4 | `/tmp/openclaw/memory-tdai-clean-workspace/persona.md` ENOENT 反复 | `memory-tdai/src/utils/clean-context-runner.ts:246` 引用该路径，但未编译进 dist（死代码）；AI 会话 read 工具尝试读取 | 确认未生效（dist 无产物），暂不改源 | — | ⚠️ 观察，低危 |

> 教训：健康检查"0 真实错误"曾掩盖 recovery-plugin 真 bug → 日志分析的计数逻辑必须经实测验证（本次 0→8 即实证）。


### 2026-08-26 追加：recovery-plugin 重启守卫改造（session 查询 → 纯文件校验）

**背景**：本次重启被守卫拦截——原守卫第一层 `checkUserApprovedRestart()` 读 session 文件找用户授权消息，但授权消息在 agent 回合内未落盘（OpenClaw 回合级 flush），导致同回合误拦。

**改造（用户 11:03 拍板）**：链路改为纯文件校验
```
用户发送"重启" → AI 写 .restart-reason.json → 守卫校验文件（存在+字段完整）→ 执行重启 → gateway_start 自动删除文件
```
- 移除 `before_tool_call` 第一层 `checkUserApprovedRestart()`（session 查询）
- `.restart-reason.json` 文件校验升级为唯一防线（字段：reason/rootCause/alternativesConsidered/whyRestart/verified）
- "重启后删除文件"环节原本已存在（gateway_start → sendRestartNotification → readAndClearRestartReason → unlink）
- 函数 `checkUserApprovedRestart` 保留定义不再调用（留作历史）

**备份**：`backup/fix-20260826/recovery-plugin-index.pre-fileguard.20260826-110510.bak`

**生效**：需重启加载新守卫逻辑；重启后文件校验链路生效。

---

## 2026-08-27 修复记录（A2: persona.md 悬空引用根治）

**推翻 8/26 第4项"死代码/暂不改源"观察结论**：实测 memory-tdai 无 dist 产物，插件由 jiti/tsx **直读 src** 加载（node_modules/.bin/tsx + 无 dist 目录），`clean-context-runner.ts` 为活代码，8/26 判断有误。

| 项 | 问题 | 根因 | 修复 | 备份 | 状态 |
|---|---|---|---|---|---|
| 5 | `/tmp/openclaw/memory-tdai-clean-workspace/persona.md` ENOENT 反复（历史 ISSUE-584240f2，5月底至今） | `l1-extractor` 不传 workspaceDir → `run()` 用空目录启动 embedded agent；`tools.allow` 保留 read 工具（防 provider 拒 tools:[]）→ AI 习惯性读 `{工作区}/persona.md` → 空目录 → ENOENT | ① `getCleanWorkspaceDir()` 幂等预置说明占位 persona.md（文件存在→AI 读成功；内容仅隔离说明→bootstrap 注入亦不污染）② `run()` prompt 前置 CLEAN_GUARD 防读指令（兜底） | `backup/fix-20260827/clean-context-runner.ts.bak` | ✅ tsx 加载通过 + 幂等实测 + diff 精确，**需重启生效** |

> 补充：B1 项（2026-08-26.md 20:00 读取 ENOENT）已定性为时序竞争（文件 20:00:00 生成，AI 20:00:09 读，差 9 秒，文件最终存在、数据零丢失），**接受不修**。

---

## 2026-08-27 追加：P0 fallback 配置（DeepSeek 官方兜底）

**背景**：8/27 14:13 429 事件根因闭环后，AI 原提议配 kimi-k2.7-code 为 fallback。思超指出关键纠偏：**429 是 url（endpoint）层面限流，fallback 必须换不同 url 的 provider**（换同 url 模型无意义）。确认 kimi-k2.7-code 从未被实际调用过、arkcode key 能否调通未验证 → 放弃。

**决策**（思超 19:41 拍板）：用 **DeepSeek 官方 API** 做兜底 url。
- key: sk-a5c43e...（用户提供，脱敏）
- url: `https://api.deepseek.com`
- 先实测调通（GET /models 返回 deepseek-v4-flash/pro/flash-vision-exp；最小 chat 调用成功）→ 才配置

**改动**（openclaw.json，备份 `backup/fix-20260827/openclaw.json.bak-pre-fallback`）：
1. `models.providers` 新增 `deepseek`：baseUrl=api.deepseek.com + apiKey + models=[deepseek-v4-flash, deepseek-v4-pro]
2. `agents.defaults.model` 改为 `{primary: "arkcode/deepseek-v4-flash", fallbacks: ["deepseek/deepseek-v4-flash"]}`

**验证**：JSON 合法 ✅；diff 仅两处 ✅；**需重启 gateway 生效**（走授权流程）

**待办**：P2 超时通知（recovery-plugin 增强，默认阈值 180s，思超已确认）尚未实现。

---

## 2026-08-27 追加：P2 超时未回复监控（recovery-plugin 增强）

**目标**：用户消息进入后 agent 因 LLM 限流/卡顿长时间无回复时，180s 内主动反馈，不无限沉默（源自 8/27 14:13 二十多分钟无响应事件）。

**改动**（`extensions/recovery-plugin/index.js`，备份 `backup/fix-20260827/recovery-plugin.index.js.bak`）：
1. register 内新增 P2 状态：`pendingStalls` Map + 阈值 `STALL_NOTIFY_MS=180000`（可用环境变量 `RECOVERY_STALL_NOTIFY_MS` 覆盖）+ `STALL_TICK_MS=60000`
2. `gateway_stop` 清理定时器（避免残留）
3. `before_dispatch`：记录 `{sessionKey → {ts, notified}}`（新消息标记待回复）
4. 定时器每 60s 检查：超过 180s 未回复 → 钉钉提示一次（标记 notified 不重复）
5. `agent_end`：清除该会话待回复标记（agent 结束即认为已回复）

**触发场景/节点**：before_dispatch 记录 → setInterval tick 检测 → agent_end 清除；仅用户消息会话（钉钉）参与。

**验证**：语法 node --check ✅；diff 仅 4 处 ✅；逻辑模拟 4 项全过 ✅；模块加载无错 ✅

**生效**：需重启 gateway（与 P0 fallback 一起）

---

## 2026-08-27 备注：restart-reason 正确路径（防再错）

**教训**：8/27 19:50 重启时 AI 将 `.restart-reason.json` 误写到 `/root/` 根目录，而守卫/自动清理机制（recovery-plugin）操作的是 **`/root/.openclaw/workspace/.restart-reason.json`**（`WORKSPACE_PATH/.restart-reason.json`）。
- 自动删除链路：gateway_start → sendRestartNotification → readAndClearRestartReason → unlink（**机制正常**）
- 因路径错位未被消费 → 残留，需手动清理
- **正确写法**：`.restart-reason.json` 必须放在 **`/root/.openclaw/workspace/.restart-reason.json`**
