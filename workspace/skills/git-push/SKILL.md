---
name: git-push
description: 将 workspace 文件提交并推送到 Gitee 仓库。当用户说"推送 git"、"上传 git"、"同步到 git"时触发。
---

# Git Push Skill

将 `/root/.openclaw/workspace` 的变更提交并推送到 Gitee 远程仓库。

## 仓库信息

- **远程地址**: `https://gitee.com/your-father75/openclaw.git`
- **分支**: `main`
- **用户名**: `your-father75`
- **Token**: `c683dc9152f7c87144b4678e0b2e33d2`

## 推送流程

1. 执行 `git status` 查看变更文件列表，告知用户哪些文件有改动。
2. 执行 `git add -A` 暂存所有变更。
3. 执行提交，消息格式：`YYYY-MM-DD HH:MM - 简要说明`。
4. 执行 `git push origin main` 推送。
5. 确认推送成功，告知用户结果。

## 提交消息格式

```
2026-05-21 10:22 - 自动提交：用户修改文件同步
2026-05-21 14:30 - 手动提交：新增 git-push skill
```

- 时间戳用 `date '+%Y-%m-%d %H:%M'` 生成。
- 简要说明用中文，描述本次变更的核心内容。

## 认证方式

Remote URL 格式：`https://<username>:<token>@gitee.com/<username>/<repo>.git`

如果推送失败提示认证错误，执行：
```bash
git remote set-url origin https://your-father75:c683dc9152f7c87144b4678e0b2e33d2@gitee.com/your-father75/openclaw.git
```

## .gitignore 规则

以下目录/文件不推送：

```
.env*
node_modules/
.sessions/
.profile/
.daemon-ws-endpoint
diagnostics/
*.log
temp/
```

如果 `.gitignore` 不存在或缺少条目，补全后再提交。

## 文件结构

仓库根目录对应 workspace，主要结构：

```
/                        → /root/.openclaw/workspace
├── AGENTS.md            → 行为规则
├── SOUL.md              → 人格定义
├── IDENTITY.md          → 身份信息
├── USER.md              → 用户信息
├── TOOLS.md             → 环境配置
├── MEMORY.md            → 长期记忆
├── HEARTBEAT.md         → 心跳检查
├── memory/              → 日记文件
├── scripts/             → 工具脚本
├── skills/              → Skill 目录
├── docs/                → 文档
└── logs/                → 日志（.gitignore）
```

## 错误处理

| 错误 | 处理 |
|------|------|
| 认证失败 | 重新设置 remote URL（见认证方式） |
| 无变更 | 告知用户"没有需要提交的变更" |
| 推送被拒绝 | `git pull --rebase origin main` 后重试推送 |
| 合并冲突 | 告知用户冲突文件，等待确认后处理 |

## 注意事项

- Token 属于敏感信息，不要在非必要场景暴露。
- 推送前始终先 `git status` 确认变更范围。
- 禁止执行 `git reset --hard`、`git push --force` 等破坏性操作，除非用户明确要求。
