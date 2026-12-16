# session-mode-plugin — 会话模式管理

**版本**：1.0.0 · **状态**：✅ 启用 · **类型**：自研核心（dsh 插件层）

## 用途
会话级模式管理：**问答模式(QA)** 和 **计划模式(Plan)**，支持会话级记忆隔离。
Plan 模式要求确认后才执行（defense-in-depth）。

## 配置
```json
{ "enabled": true, "config": { "defaultMode": "qa", "memoryScope": "session", "qaAllowReadonly": true, "planRequireConfirmation": true } }
```
