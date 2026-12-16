---
name: project-dashboard
version: 1.0.0
description: harness-dashboard 项目级维护工具。用于查看 Dashboard 运行状态、管理会话连接、记录开发日志、追踪和解决前端/服务端问题。覆盖 React 前端、server.mjs 生产服务、WebSocket 实时通信、Gateway 客户端、Vite 构建、星辰宇宙视觉组件等所有模块的维护和诊断。
keywords: [harness-dashboard, dashboard, 仪表盘, 状态面板, 项目维护, 项目诊断, 项目日志, 前端, 服务端, server.mjs, WebSocket, Gateway, 会话, chat, 消息, 实时通信, Vite, React, 构建, 部署, 端口, 51015, 星辰宇宙, 视觉组件, 开发日志, 问题追踪, CHANGELOG, server.log, 项目状态, 诊断记录, dashboard怎么样了, dashboard正常吗, dashboard出问题了, dashboard挂了, dashboard打不开, dashboard访问不了, dashboard没反应, dashboard检查, dashboard状态, dashboard健康, dashboard诊断一下, dashboard怎么回事, 前端挂了, 服务端挂了, 页面打不开, 网站访问不了, WebSocket断开, 实时消息收不到, 消息发不出去, 会话列表为空, 构建失败, 部署异常, server日志, 服务异常, 端口不通, 聊天页面, 对话不显示]
license: MIT
metadata:
  openclaw:
    emoji: 📊
    requires: {}
---

# project-dashboard

harness-dashboard 项目级维护工具。

## 命令

| 命令 | 功能 | 说明 |
|------|------|------|
| `/dash status` | 项目健康概览 | 检查服务进程/构建状态/日志 |
| `/dash log <内容>` | 记录开发日志 | 追加到 .project-log/ 今日文件 |
| `/dash issue` | 问题追踪 | 查看所有问题 |
| `/dash issue open <标题> -p <优先级>` | 新增问题 | 追加到 ISSUES.md |
| `/dash issue close <#id> -f <方案>` | 关闭问题 | 更新 ISSUES.md 状态 |
| `/dash search <关键词>` | 关键字检索 | 在 .project-log/ 全量文件搜索 |
| `/dash diagnose` | 自动诊断 | 检查服务/构建/日志/配置 |
| `/dash fix <#id> <方案>` | 执行修复 | 按 ISSUES.md 方案修复后验证 |

## 数据文件

项目根目录: `/root/projects/harness-dashboard/.project-log/`

- 系统全貌 → `SYSTEM-OVERVIEW.md`
- 问题追踪 → `ISSUES.md`
- 诊断记录 → `DIAGNOSES.md`
- 每日日志 → `YYYY-MM-DD.md`

## 关键字检索

`/dash search <关键词>` 在 `.project-log/` 全量 grep 搜索，返回匹配段落及来源。

## 执行流程

每次触发 `/dash-xxx` 命令：
1. **前置检查**：读 ISSUES.md → 有未解决问题则提示
2. **执行命令**：按用户意图执行对应功能
3. **后置处理**：如需记录则写入对应文件

## 诊断规范

**问题排查时，必须按以下顺序执行：**

1. **先查修复日志**：读 ISSUES.md + DIAGNOSES.md → 分析历史修复记录，判断当前问题是否与已知问题同根因
2. **分析可能原因**：基于历史记录和症状，列出最可能的 2-3 个根因假设
3. **有重点地阅读代码**：带着假设去验证，只读与假设相关的文件，避免全量扫描
4. **验证后汇报**：确认根因后再汇报结论

> ⚠️ 禁止：不查历史日志就直接全量读代码排查。有历史修复记录的问题，先看日志再动手。
