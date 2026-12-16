# OpenClaw 部署架构（唯一真相源）

> **版本**: v3.0 · **最后更新**: 2026-08-24 · **维护者**: 小思 (AI Assistant)
> 本文件是当前 OpenClaw 部署的**唯一架构真相源**。任何架构变更必须先更新本文档再改代码。
> 旧版 `ARCHITECTURE.md v2.0`（2026-04 TDAI 架构）已归档，见 git 历史。

---

## 1. 系统概览

一套基于 **OpenClaw 2026.3.24** 的个人 AI 助手部署：
- **多通道**：钉钉（当前唯一启用）+ 可扩展（wecom/feishu/QQ/微信/元宝等插件就绪）
- **多代理**：单默认代理「小思」（人工 + AI 双身份）
- **守护增强层**：8 个自研插件（审计/守卫/恢复/会话模式/子代理优化/记忆）构建工程防线
- **能力层**：四层记忆（tdai）+ 40 技能 + 分类脚本库
- **运行环境**：单机 headless，Gateway 常驻，cron 驱动每日任务

### 架构分层（对照 Codex 生产级分层）

```
┌─────────────────────────────────────────────┐
│ 内核层  OpenClaw 本体（第三方，只配置不改源码）│
│   Gateway / Agent-Loop / Channels / WS控制面  │
├─────────────────────────────────────────────┤
│ 守护层  extensions/ 15 插件（8 自研）         │
│   审计·守卫·恢复·会话模式·子代理·记忆          │
├─────────────────────────────────────────────┤
│ 能力层  memory/ + skills/ + scripts/ + docs/ │
├─────────────────────────────────────────────┤
│ 工具层  my-openclaw/ harness-dashboard/      │
│         codex/ （独立项目，见 §9）            │
└─────────────────────────────────────────────┘
```

---

## 2. 内核层（OpenClaw）

| 组件 | 说明 |
|---|---|
| Gateway 守护进程 | 长驻进程，拥有所有消息面 + WS 控制面（`127.0.0.1:18789`） |
| Agent Loop | `runEmbeddedPiAgent`：消息→上下文组装→推理→工具→响应 |
| Channels | 消息通道插件（钉钉启用） |
| 会话 | 会话级隔离，串行 lane，session 文件持久化 |
| 记忆内核 | 启动注入 `memory/今天+昨天` + `MEMORY.md`；`memory/**/*.md` 递归索引 |

**不可改动红线**（升级会覆盖，改了白改）：
- `/root/.local/share/pnpm/global/5/.../openclaw/dist/`（打包产物）
- 约定文件：`AGENTS.md` `SOUL.md` `USER.md` `MEMORY.md` `HEARTBEAT.md` `SESSION-STATE.md`

---

## 3. 守护层（extensions/，8 自研插件）

> 职责：为 Agent 构建**工程防线**（可观测/约束/恢复/模式/性能）。均为 `on(hook)` 注册，不拦截核心逻辑。

### 钩子矩阵（谁监听什么）

| 钩子 | audit-trail | harness-guard | recovery | session-mode | subagent-opt | memory-tdai | tdai-opt |
|---|---|---|---|---|---|---|---|
| `before_dispatch` | | ✅ | ✅ | ✅ | | | ✅ |
| `before_tool_call` | ✅ | | ✅ | ✅ | | | |
| `after_tool_call` | ✅ | | | | | | |
| `before_prompt_build` | ✅ | | | ✅ | ✅ | ✅ | ✅ |
| `before_compaction` | ✅ | | | | | | |
| `after_compaction` | ✅ | | | | | | |
| `llm_input` | ✅ | | | | | | |
| `tool_result_persist` | ✅ | | | | | | |
| `agent_end` | | | ✅ | ✅ | ✅ | ✅ | |
| `gateway_start` | ✅ | | ✅ | | | | |
| `gateway_stop` | | | ✅ | | ✅ | ✅ | |
| `session_end` | | | | | ✅ | | |
| `subagent_*` | | | | | ✅ | | |

**⚠️ 钩子重叠风险**：`before_prompt_build` 有 6 个插件监听、`before_dispatch` 有 4 个——执行顺序与潜在冲突见 `docs/hooks-governance.md`。修改任一插件前必须核对矩阵。

### 插件职责

| 插件 | 版本 | 职责 |
|---|---|---|
| `audit-trail-plugin` | 0.2.0 | append-only 审计账本（工具/记忆/压缩/LLM 输入留痕）→ `memory/audit/*.jsonl` |
| `harness-guard-plugin` | 1.0.0 | Harness 流程守卫（Plan→Execute→Verify→Ship 顺序） |
| `recovery-plugin` | 1.0.0 | 压缩恢复 + 重启通知 + 审计交叉校验 + 上下文注入 |
| `session-mode-plugin` | 1.0.0 | 会话模式（QA/Plan）+ 记忆隔离 |
| `subagent-optimizer` | 1.0.0 | 子代理优化（推测执行/心跳/错误恢复/fork 缓存） |
| `memory-tdai` | 0.1.2 | 四层记忆（捕获/结构化/画像/检索） |
| `memory-tdai-optimizer` | 1.0.0 | TF-IDF 语义搜索 + Prompt 缓存 |
| `context-optimizer` | 1.0.0 | **已停用**（2026-08-24 从 allow 白名单移除，见 §8 历史） |

---

## 4. 能力层

| 资产 | 位置 | 说明 |
|---|---|---|
| 记忆 | `memory/` | 纯日志 `YYYY-MM-DD.md` + 子目录 `news/personality/topics/audit`（见 `memory/README.md`） |
| 技能 | `skills/`（40） | 能力库，治理见 P2（`SKILLS.md` 索引） |
| 脚本 | `scripts/` | 按功能分目录 + 根软链接（见 `scripts/README.md`） |
| 文档 | `docs/` | 本文档 + 专题（见 `docs/README.md`） |
| 配置 | `~/.openclaw/openclaw.json` | 集中配置 + 快照/changelog（见 `docs/config-management.md`） |

---

## 5. 数据流（一次对话）

```
钉钉消息 → Gateway(ddingtalk 通道)
  → message_received hook
  → Agent Loop (runEmbeddedPiAgent)
      ├─ before_prompt_build（6 插件：记忆注入/审计/模式/子代理）→ 组装上下文
      ├─ LLM 推理（arkcode/deepseek-v4-flash）
      ├─ 工具调用 → before_tool_call（守卫/审计）→ 执行 → after_tool_call（审计 runId 贯穿：llm/tool）
      ├─ tool_result_persist（审计）
      └─ agent_end（恢复/模式/审计/记忆）
  → 压缩策略：内存超限触发 compaction（before/after 审计）
  → message_sending → 钉钉回复
  → message_sent
```

---

## 6. 配置管理

- 集中式：`~/.openclaw/openclaw.json`（含密钥，不进 git）
- 变更纪律：改前快照 `backup/config/openclaw.json.snapshot-<ts>`，改后记 `docs/config-management.md` changelog，重启前汇报获批
- 插件白名单：`plugins.allow`（**白名单制**——只加载列表内插件，2026-08-24 起从 allow 移除 context-optimizer）

---

## 7. 运维

| 操作 | 命令/位置 |
|---|---|
| 重启 | `openclaw gateway restart`（需先写 `.restart-reason.json` + 用户批准） |
| 健康检查 | cron 06:00 `daily-health-check.sh` → 钉钉报告 |
| 定时任务 | cron：06/09/14/20 点 `task-runner.sh`（学习/新闻/GitHub/性格） |
| 审计 | `memory/audit/*.jsonl` + recovery 交叉校验 |
| 日志 | `/tmp/openclaw/openclaw-YYYY-MM-DD.log` |

---

### 可观测性：runId 贯穿范围（P4 验证结论）

- **覆盖**：`request/llm`、`tool/call`、`tool/result`、`request/compact`（事件提供 runId）
- **不覆盖**：`request/inject`（before_prompt_build 事件契约不提供 runId）→ 靠 `sessionKey` + `ts` 就近关联
- 代码已留 `runId` 字段位（事件未来若提供则自动生效），无副作用

## 8. 架构变更历史

| 日期 | 变更 |
|---|---|
| 2026-08-24 | 架构 v3.0：本文件重写（对齐当前 OpenClaw 架构） |
| 2026-08-24 | context-optimizer 根因修复：从 `plugins.allow` 移除（此前 enabled:false 被白名单覆盖） |
| 2026-08-24 | 规范化：文档/记忆/脚本/插件/配置五层改造 |
| 2026-04-10 | 旧架构 v2.0（TDAI，已归档） |

---

## 9. 独立项目（工具层，`~/projects/` 待迁移）

| 项目 | 说明 | 当前位置 |
|---|---|---|
| `my-openclaw` | OpenClaw 从零重写原型（42M） | ~/projects/（已迁出） |
| `harness-dashboard` | 管理面板（484M） | ~/projects/（已迁出） |
| `codex` | Codex 源码克隆（98M，gitignore） | ~/projects/（已迁出） |
| `codex-analysis` | Codex 架构分析产物 | ~/projects/（已迁出） |

---

## 10. 目录导航

- 架构：本文件
- 文档索引：`docs/README.md`
- 脚本索引：`scripts/README.md`
- 记忆规范：`memory/README.md`
- 插件清单：`extensions/README.md`
- 配置管理：`docs/config-management.md`
- 钩子治理：`docs/hooks-governance.md`
