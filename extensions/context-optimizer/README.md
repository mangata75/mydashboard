# context-optimizer — 上下文精简

**版本**：1.0.0 · **状态**：⛔ 禁用 · **类型**：自研核心（dsh 插件层）

## 用途
异步上下文精简插件：在 **140k token** 时自动精简，保留关键决策和最近对话。

## 配置
```json
{ "enabled": false, "config": { "triggerThreshold": 900000, "preemptiveThreshold": 800000, "targetTokens": 600000, "strategy": "hybrid", "asyncOptimization": true } }
```

## 状态说明
当前 **disabled**（`openclaw status` 有警告：disabled 但配置残留）。
如需启用或彻底清理配置，请确认后处理。

## 维护
- 与 OpenClaw 内置 compaction / memoryFlush 的关系需评估后决定去留
