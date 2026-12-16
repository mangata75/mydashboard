# skills — 技能库索引

> 治理日期：2026-08-24（P2 技能治理）。当前 **34 个技能**（原 40，归档 6 个废弃/重复）。
> 技能按需搜索加载，本索引帮助盘点与定位。修改技能前先核对本表。

## 核心（高频/基础设施）

| 技能 | 来源 | 用途 |
|---|---|---|
| `find-skills` | 自研 | 技能发现总入口（最高优先级） |
| `skill-creator-canonical` | 自研 | 创建/编辑/审计 AgentSkill |
| `skillhub-preference` | 自研 | skillhub 优先的技能安装/发现 |
| `session-router` | 自研 | 主会话路由（分流到子代理） |
| `subagent-tracker` | 自研 | 并发子代理任务追踪汇总 |
| `daily-tasks` | 自研 | 每日定时任务（新闻/性格分析） |
| `git-push` | 自研 | 提交并推送 workspace 到 Gitee |

## 记忆与知识

| 技能 | 来源 | 用途 |
|---|---|---|
| `memory-test` | 自研 | memory-tdai 功能测试套件 |
| `memory-hygiene` | 自研 | Clawdbot 向量记忆清理（⚠️ 旧系统，可能废弃） |
| `hsc-kb` | 自研 | HSC 知识文库（/hscMem 命令） |
| `prd-wiki` | 自研 | PRD 知识库（被 fencitihuoquan 依赖） |
| `project-tdai-memory` | 自研 | tdai 记忆项目维护 |
| `ima-skills` / `ima-skill-ref` | 自研 | IMA API 技能 |

## 渠道与工具

| 技能 | 来源 | 用途 |
|---|---|---|
| `dingtalk-file-send` | 自研 | 发文件到钉钉 |
| `github` | 模板 | GitHub CLI 操作 |
| `summarize` | 模板 | URL/文件摘要 |
| `openclaw-tavily-search` | 模板 | Tavily 网页搜索 |
| `obsidian-direct` | 模板 | Obsidian 笔记 |
| `tencentcloud-lighthouse-skill` | 模板 | 腾讯云轻量服务器 |
| `tencent-cos-skill` | 模板 | 腾讯 COS 存储（11M，含 SDK） |
| `tencent-docs` | 模板 | 腾讯文档 |
| `tencent-meeting-skill` | 模板 | 腾讯会议 |
| `agent-browser-clawdbot` | 自研 | 无头浏览器自动化 |
| `auto-testcase-generator` | 自研 | 测试用例生成 |
| `proactive-agent` | 自研 | 主动性代理框架 |

## 项目

| 技能 | 来源 | 用途 |
|---|---|---|
| `agent-dev-harness` | 自研 | Agent 开发 Harness 工作流 |
| `project-dashboard` | 自研 | harness-dashboard 面板维护（路径已指向 ~/projects/） |
| `fencitihuoquan-linker` | 自研 | 分次提货券需求关联 |
| `ui-ux-design-suite` | 自研 | UI 设计+审计（融合视图，知识层指向 distinctive-ai-design） |
| `distinctive-ai-design` | 自研（改自 Codex skill） | **UI 设计主入口**：三方向→brief→截图盲评→减法精修 + 设计知识层（原 ui-ux-pro-max 数据与脚本已并入 `knowledge/`） |

## 第三方（clawhub 安装）

| 技能 | 来源 | 用途 |
|---|---|---|
| `@clawhub_itsjustdri` | clawhub | 第三方技能 |
| `@clawhub_tommygeoco` | clawhub | 第三方技能 |

## 新闻

| 技能 | 来源 | 用途 |
|---|---|---|
| `news-aggregator` | 自研 | 国内外经济/科技新闻汇总 |

## 已归档（~/archive/skills/，2026-08-24）

- `context-optimizer-test` — 测已停用的 context-optimizer
- `gsd-shortcut` — 依赖已迁出的 .gsd
- `war-room` — 依赖已迁出的 war-rooms
- `memory-4layer` — 被 memory-tdai 四层记忆取代
- `hsc-kb.skill` / `subagent-tracker.skill` — 空壳重复

## 规范

1. 新增技能：建 `SKILL.md`（name/description 必填）+ 本表登记
2. 废弃技能：归档到 `~/archive/skills/`，不在 skills/ 留存
3. 技能命名：小写连字符，不用 `.skill` 后缀
