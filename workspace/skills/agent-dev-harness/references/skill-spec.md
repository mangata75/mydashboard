# Skill 开发规范

> OpenClaw Skill 开发的标准结构和内容规范

---

## 文件结构

```
skills/{skill-name}/
├── SKILL.md              # 入口文件（必须）
├── commands/             # 命令定义目录
│   ├── {command-1}.md
│   └── {command-2}.md
├── agents/               # 子 Agent 定义（可选）
│   └── {agent-name}.md
├── templates/            # 输出模板（可选）
│   └── {template-name}.md
├── scripts/              # 辅助脚本（可选）
│   └── {script-name}.sh
└── references/           # 参考文档（可选）
    └── {reference-name}.md
```

---

## SKILL.md 规范

### 必需字段

```markdown
---
name: {skill-name}
description: {简短描述}
version: {语义化版本}
---

# {Skill 名称}

> 一句话描述

---

## 核心功能

{功能说明}

---

## 命令列表

| 命令 | 功能 | 参数 |
|------|------|------|
| `/{command-1}` | {功能} | {参数说明} |

---

## 使用示例

\`\`\`
/{command-1} {参数}
\`\`\`

---

## 注意事项

{使用限制、依赖、注意事项}

---

@./commands/{command-1}.md
```

### 命名规范

- **name**: 小写字母 + 连字符，如 `hello-skill`
- **description**: 一句话，不超过 100 字符
- **version**: 语义化版本，如 `1.0.0`

---

## 命令文件规范

### 文件结构

```markdown
---
name: {command-name}
description: {命令描述}
argument-hint: "<参数说明>"
---

# /{command-name} 命令

## 功能

{详细功能说明}

## 参数

| 参数 | 类型 | 必需 | 说明 |
|------|------|------|------|
| {param} | {type} | {是/否} | {说明} |

## 执行流程

1. {步骤1}
2. {步骤2}
3. {步骤3}

## 输出

{命令执行后的输出内容}

## 示例

\`\`\`
用户: /{command-name} {参数}
AI: {响应示例}
\`\`\`
```

---

## Agent 文件规范

```markdown
---
name: {agent-name}
description: {Agent 描述}
---

# {Agent 名称} Agent

## 角色

{Agent 的职责说明}

## 输入

- {输入项1}: {说明}
- {输入项2}: {说明}

## 任务

1. {任务1}
2. {任务2}

## 输出

- {输出文件}: {内容说明}

## 约束

- {约束条件1}
- {约束条件2}

---

*独立上下文窗口 Agent*
```

---

## 最佳实践

### 1. 命令命名

- 使用小写字母 + 连字符
- 动词开头，如 `create-`, `update-`, `delete-`
- 避免与系统命令冲突

### 2. 描述清晰

- 一句话说清楚功能
- 包含主要使用场景

### 3. 参数设计

- 必需参数放在前面
- 可选参数使用 `--` 前缀
- 提供默认值说明

### 4. 错误处理

- 提供清晰的错误消息
- 给出修复建议
- 记录到日志文件

### 5. 文件引用

- 使用 `@./` 相对路径引用项目内文件
- 使用 `@skills/` 引用其他 skill
- 使用 `@docs/` 引用文档

---

## 质量检查清单

- [ ] SKILL.md 包含必需 frontmatter 字段
- [ ] 所有命令文件有清晰的参数说明
- [ ] 提供使用示例
- [ ] 错误消息清晰友好
- [ ] 无硬编码敏感信息
- [ ] 文件结构符合规范
