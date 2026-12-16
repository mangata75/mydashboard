# 错误消息模板

> 统一的错误消息格式和用户引导

---

## 消息结构

```markdown
{图标} {错误码}: {错误标题}

{错误描述}

{建议操作}

{示例命令}
```

---

## 错误码定义

| 前缀 | 类型 | 示例 |
|------|------|------|
| `P-Gxx` | Plan Gate | P-G01, P-G07 |
| `E-Gxx` | Execute Gate | E-G01, E-G04 |
| `V-Gxx` | Verify Gate | V-G01, V-G06 |
| `S-Gxx` | Ship Gate | S-G01, S-G05 |
| `H-xxx` | Harness 系统错误 | H-001 |

---

## 常用消息模板

### H-001: Harness 未初始化

```markdown
❌ H-001: Harness 未初始化

未找到状态文件: .harness/HARNESS-STATE.md

请先执行初始化:
  /harness-plan <需求描述>
```

### H-002: 阶段顺序错误

```markdown
❌ H-002: 阶段顺序错误

不能从 {current_phase} 跳转到 {target_phase}

请按顺序执行:
  1. /harness-plan (当前需要)
  2. /harness-execute
  3. /harness-verify
  4. /harness-ship

当前状态: {current_phase} ({phase_status})
```

### H-003: 阶段未完成

```markdown
❌ H-003: 阶段未完成

{required_phase} 阶段尚未完成

请先完成:
  /harness-{required_phase}

当前状态: {current_phase} ({phase_status})
```

### P-G07: 用户确认设计

```markdown
🚫 P-G07: 需要用户确认设计（BLOCKER）

请查看以下文件:
  - docs/REQUIREMENTS.md
  - docs/DESIGN.md

确认设计符合预期后，回复:
  设计没问题，继续实现
```

### E-G04: 敏感信息泄露

```markdown
🚫 E-G04: 发现敏感信息泄露风险（BLOCKER）

以下文件包含硬编码的敏感信息:
  {file_list}

请移除硬编码，使用环境变量或配置文件:
  - process.env.PASSWORD
  - process.env.SECRET_KEY
  - process.env.API_TOKEN

修复后重新执行:
  /harness-execute
```

### V-G06: 用户验收确认

```markdown
🚫 V-G06: 需要用户验收确认（BLOCKER）

请查看测试报告:
  .harness/TEST-REPORT.md

确认功能符合预期后，回复:
  功能没问题，可以发布
```

### S-G04: 发布审批

```markdown
🚫 S-G04: 需要发布审批（BLOCKER）

请确认发布:
  - 查看测试报告: .harness/TEST-REPORT.md
  - 查看变更日志: CHANGELOG.md

确认后回复:
  发布吧
```

### S-G05: Gateway 重启审批

```markdown
🚫 S-G05: 需要 Gateway 重启审批（BLOCKER）

⚠️ 根据 USER.md 规则，Gateway 重启需要单独审批

发布此插件需要重启 Gateway。

确认后回复:
  同意重启 Gateway
```

---

*错误处理机制: P0-09*