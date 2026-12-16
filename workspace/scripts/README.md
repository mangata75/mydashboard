# scripts — 脚本库索引

> 规范化整理：2026-08-24。按功能分目录；**根目录软链接指向实际文件**（cron/systemd/技能/插件的旧引用全部兼容）。

## 目录结构

```
scripts/
├── task-runner.sh        # 【cron 入口】定时任务调度器（06/09/14/20 点）
├── daily-health-check.sh # 【cron 入口】每日健康检查主入口
├── core/                 # 运维核心
├── memory/               # 记忆与技能相关
├── news/                 # 新闻简报
├── utils/                # 通用工具
└── archive/              # 废弃旧系统（memory-tdai 已取代）
```

> 根目录所有 `.sh/.py/.js` 均为**软链接** → 指向子目录实际文件。改脚本请到子目录改。

## core/ — 运维核心

| 脚本 | 用途 |
|---|---|
| `health-check-plugin.sh` | 插件与服务健康检查 v1.0（daily-health-check 调用） |
| `alert-aggregator.sh` | 发送完整详细健康报告 v3.0 |
| `log-analyzer.sh` | 日志深度分析系统 v3.1 |
| `l0-session-alert.sh` | L0 会话隔离告警（向量库 session_key / HEARTBEAT 污染检测） |
| `plugins-audit.js` | 插件审计 |
| `dump-effective-config.js` | 导出生效配置 |
| `security-scan-basic.sh` | 安全扫描系统 v2.0 |
| `monitor_wal.sh` | 监控 WAL 文件状态 |
| `process-cleaner.sh` | 进程清理系统 |
| `session-archiver.sh` | Session 归档系统 |
| `session-cleanup.sh` | Session 清理 |
| `cleanup.sh` | 服务器清理 |
| `openclaw-task.service/.timer` | systemd 单元（旧 task 系统，见 archive） |

## memory/ — 记忆与技能

| 脚本 | 用途 |
|---|---|
| `openclaw-memory-hook.sh` | 记忆系统钩子 v2.0（消息处理，引用 memory-hook-cli.py） |
| `memory-hook-cli.py` | 记忆钩子 CLI |
| `personality-analysis.sh` | 性格分析自动推送（task-runner 20 点调用） |
| `meta-cognition-scan.sh` | 元认知层：知识盲区扫描 |
| `self-evolution-extract.sh` | 自监督进化层：对话提炼 |
| `skill-optimizer.sh` | 用户问题追踪系统 v2.0 |
| `optimization-auto.sh` | 自动运行（每小时） |

## news/ — 新闻简报

| 脚本 | 用途 |
|---|---|
| `github-trending.sh` | GitHub Trending 任务执行（task-runner 14 点调用） |
| `github-trending-format.py` | Trending 格式化 |
| `news-briefing-retry.sh` | 新闻简报失败兜底重试（crontab 09:05/09:10/09:20 触发，3 次退避重跑，3 次失败出报告+钉钉提示） |

> `news-briefing-retry.sh`（2026-09-15 新增）：`openclaw cron run` 触发重跑后**轮询等待**任务完成再判定（该命令是异步入队，立即复查会误判失败）。非侵入，零插件/零核心改动。判重源：`cron/runs/31b78fab...jsonl` 最后一条 finished 记录。

## utils/ — 通用工具

| 脚本 | 用途 |
|---|---|
| `retry-lib.sh` / `retry-wrapper.sh` | 重试机制（任务包装 + 防重复） |
| `send-ddingtalk-text.sh` | 发文本到钉钉（绕过内容审查） |
| `send-file-to-ddingtalk.sh` | 发文件到钉钉（skill 引用） |
| `simple-llm-caller.py` | 简易 LLM 调用 |
| `kimi-vision.py` / `vision.py` / `ocr_image.py` | 视觉/OCR（skill 引用） |
| `ima-upload.sh` | IMA API 写入 |
| `gen-session-token.sh` / `get-session-token.sh` / `get-dashboard-token.sh` | Token 生成/获取 |
| `alias` / `skill` / `cost` / `mcp-builder` / `query-engine` | 旧快捷命令（无扩展名） |

## archive/ — 废弃（memory-tdai 已取代，保留软链接兼容）

- `memory` / `memory2` / `memory_auto` — 旧记忆 CLI（Phase 1/2）
- `task` / `task-state` / `task_tracker/` — 旧任务追踪系统
- `process-cleaner.sh.bak-20260819` — 备份残留

## 引用关系（关键）

- **cron** → `task-runner.sh` + `daily-health-check.sh`
- `task-runner.sh` → `github-trending.sh`(news/) + `personality-analysis.sh`(memory/)
- `daily-health-check.sh` → session-archiver / process-cleaner / security-scan / log-analyzer / health-check-plugin / skill-optimizer / alert-aggregator（均在 core/，软链接兼容）
- `skills/*` → `vision.py` / `ocr_image.py` / `send-file-to-ddingtalk.sh`
- `openclaw-memory-hook.sh` → `memory-hook-cli.py`
