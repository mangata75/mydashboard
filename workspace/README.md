# OpenClaw Workspace — 思超的个人工作区

> 本目录是 OpenClaw 代理（小思）的工作区，也是所有知识、脚本、技能、记忆的家。
> 整理日期：2026-08-24（规范化改造）

## 这是什么

一套基于 OpenClaw 的个人 AI 助手部署：多通道（钉钉/微信/QQ）+ 定时任务 + 记忆系统 + 自研插件（审计/守护/上下文优化/子代理优化/记忆 tdai）。

## 目录结构

```
workspace/
├── AGENTS.md          # 代理行为准则（规则、纪律、红线）
├── SOUL.md            # 人设：小思（老师+助理+朋友）
├── USER.md            # 用户信息：黄思超（思超）
├── IDENTITY.md        # 身份：小思
├── MEMORY.md          # 长期记忆（蒸馏后的精华）
├── HEARTBEAT.md       # 心跳检测任务清单
├── TOOLS.md           # 本地工具/环境笔记
├── SESSION-STATE.md   # 会话状态（health-check 依赖，勿动）
├── README.md          # 本文件：总入口
├── memory/            # 记忆系统（日志 + 专题，见 memory/README.md）
│   ├── YYYY-MM-DD.md  # 每日日志（今天/昨天启动必读，勿改名）
│   ├── news/          # 新闻简报专题
│   ├── personality/   # 性格分析专题
│   ├── topics/        # 技术分析专题
│   └── audit/         # 审计账本（recovery 插件写入）
├── docs/              # 文档（架构/设计/规范，见 docs/README.md）
│   └── archive/       # 已归档的旧文档
├── scripts/           # 脚本（健康检查/新闻/记忆/工具，见 scripts/README.md）
├── skills/            # 技能库（SKILL.md 驱动的工具集）
├── extensions/        # 自研插件（在 ~/.openclaw/extensions/）
├── codex/             # → 已迁 ~/projects/codex
├── codex-analysis/    # Codex 架构分析（含图）
├── harness-dashboard/ # 管理面板
└── experiments/       # 实验代码
```

## 关键约定（红线）

- **`memory/今天.md`、`memory/昨天.md`、`MEMORY.md`**：OpenClaw 启动必读，**禁止改名/移动**
- **`SESSION-STATE.md`**：health-check-plugin.sh 硬编码引用，**禁止移动**
- **`memory/coaching-plan.md`**：MEMORY.md 引用，**禁止移动**
- **重启 Gateway 前必须先向思超汇报并获批**（USER.md 规则）
- 配置变更后必须执行验证命令确认生效（AGENTS.md 纪律）

## 快速导航

- 架构与设计 → `docs/`
- 脚本清单 → `scripts/`
- 记忆规范 → `memory/README.md`
- Codex 源码分析 → `codex-analysis/`
