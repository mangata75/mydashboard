---
name: project-tdai-memory
version: 1.0.0
description: tdai-memory 记忆系统项目级维护工具。用于查看记忆系统运行状态、记录开发日志、追踪和解决记忆相关问题。覆盖 memory-tdai 插件、memory_indexer 调度、ONNX Embedding 服务、记忆管线(L0→L3)、向量存储等所有组件的维护和诊断。
keywords: [memory-tdai, tdai-memory, 记忆系统, 记忆插件, 记忆维护, 记忆诊断, 记忆问题, 记忆日志, 记忆异常, memory_indexer, auto_scheduler, ONNX, embedding, 向量, vector, 记忆管线, pipeline, L0, L1, L2, L3, 自动召回, auto-recall, auto-capture, 场景归纳, scene, 用户画像, persona, 记忆搜索, memory_search, conversation_search, 项目日志, 开发日志, 问题追踪, optimizer, 优化器, context-optimizer, 死代码, 诊断记录, 记忆怎么样了, 记忆正常吗, 记忆出问题了, 记忆不工作, 记忆不生效, 记忆挂了, 记忆坏了, 记忆没反应, 记忆检查, 记忆状态, 记忆健康, 记忆诊断一下, 记忆怎么回事, 记忆系统状态, ONNX服务, ONNX挂了, 向量服务, 向量库, 记忆管线异常, L1提取, L2场景, L3画像, 记忆搜索工具, 记忆搜索不工作, 自动召回, 记忆召回, 记忆调度, 定时任务, 记忆优化, 记忆有问题]
license: MIT
metadata:
  openclaw:
    emoji: 📋
    requires: {}
---

# project-tdai-memory

tdai-memory 记忆系统的项目级维护工具。

## 命令

| 命令 | 功能 | 说明 |
|------|------|------|
| `/tdai status` | 系统健康概览 | 检查插件注册/crontab/数据目录/日志 |
| `/tdai log <内容>` | 记录开发日志 | 追加到 .project-log/ 今日文件 |
| `/tdai issue` | 问题追踪 | 查看所有问题 |
| `/tdai issue open <标题> -p <优先级>` | 新增问题 | 追加到 ISSUES.md |
| `/tdai issue close <#id> -f <方案>` | 关闭问题 | 更新 ISSUES.md 状态 |
| `/tdai search <关键词>` | 关键字检索 | 在 .project-log/ 全量文件搜索，返回匹配段落 |
| `/tdai diagnose` | 自动诊断 | 检查系统各组件运行状态 |
| `/tdai fix <#id> <方案>` | 执行修复 | 按 ISSUES.md 方案修复后验证 |

## 数据文件

项目根目录: `experiments/.project-log/`

- 系统全貌 → `SYSTEM-OVERVIEW.md`
- 问题追踪 → `ISSUES.md`
- 诊断记录 → `DIAGNOSES.md`
- 每日日志 → `YYYY-MM-DD.md`

## 关键字检索

`/tdai search <关键词>` 按以下优先级搜索：

```
1. SYSTEM-OVERVIEW.md    → 系统组件、架构相关
2. ISSUES.md             → 问题记录、修复方案相关
3. DIAGNOSES.md          → 排查过程、根因分析相关
4. YYYY-MM-DD.md         → 日常改动记录
```

通过 `grep -ri` 在 `.project-log/` 全量搜索，返回匹配的段落及来源文件名。

## 执行流程

每次触发 `/tdai-xxx` 命令：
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
