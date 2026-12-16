# MEMORY.md - 长期记忆

## 操作日志
- 每次修改任何文件（AGENTS.md、SOUL.md、TOOLS.md、IDENTITY.md、USER.md、MEMORY.md 等）时，同步更新 agentLog.md
- 2026-04-09: 添加系统操作规则到 USER.md：每次重启 Gateway 前必须先汇报，等待用户批准后才能执行
- 2026-04-20: 添加执行纪律：任何工具调用（read/exec等）后，立即检查"用户的原始请求完成了吗？"，未完成则继续执行，不中途停顿等待
- 2026-05-06: 重构心跳系统为日执行（每日06:00），新增6模块：Session归档、进程清理、安全扫描、日志分析、Skill优化、告警聚合。使用War Room头脑风暴产出完整方案。
- 2026-05-11: 发现并修复 cron 定时任务缺失问题。根因：虽然 MEMORY.md 记录"新闻简报已恢复"，但实际未添加到 crontab。已补全四个定时任务（06:00 LLM Course、09:00 新闻简报、14:00 GitHub Trending、20:00 性格分析）。同时手动补发今日新闻简报。
- 2026-05-13: 修复健康检查脚本2处语法错误（log-analyzer.sh:325、skill-optimizer.sh:259）。根因：`grep -c || echo 0` 在无匹配时输出两次 `0\n0`，导致整数运算失败。修复：改用 `if ! var=$(grep -c); then var=0; fi` 模式。
- 2026-05-16: 心跳检查发现 20:00 性格分析任务缺失于 crontab（虽然脚本已支持）。补全四个定时任务：06:00 LLM Course、06:00 健康检查、09:00 新闻简报、20:00 性格分析。
- 2026-05-20: "说明方案" ≠ "确认执行"规则加入 AGENTS.md。未经确认直接修改 Dashboard API 代码，已回退。
- 2026-05-20: memory-tdai hook 在 5月18日后停止触发，健康检查未报出。已修复健康检查脚本增加 QA/L1 更新时间检查。重启 Gateway 恢复 hook。
- 2026-05-20: 禁用 session 文件清理（archiveAfterMinutes: 0）。
- 2026-05-20: 初始化 Gitee 仓库（https://gitee.com/your-father75/openclaw.git），整理 workspace 目录结构。
- 2026-05-20: 清理 MEMORY.md 冗余内容（每日定时任务表、新闻模板），以 crontab 和 SKILL.md 为准。

## 思超能力锻炼计划
- 目标：锻炼总结能力 + 系统思维
- 方式：自然融入日常对话，一周 2-3 次
- 详细规则：memory/coaching-plan.md
- 启动时间：2026-07-16

## 重要区分
- **健康检查** = cron 定时任务，每日 06:00 执行，检查前一天日志
- **心跳检测** = Gateway 轮询，检查会话存活，触发 HEARTBEAT.md 任务
- 两者完全独立，不要混淆

## 用户信息

- 用户：黄思超
- 钉钉 ID：132028256339857868
- 关系：朋友 + 老师 + 助理
