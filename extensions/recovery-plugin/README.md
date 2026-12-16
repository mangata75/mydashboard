# recovery-plugin — 压缩恢复

**版本**：1.0.0 · **状态**：✅ 启用 · **类型**：自研核心（dsh 插件层）

## 用途
- 检测压缩（compaction）后恢复活跃任务
- 重启通知（gateway_start 发送）
- 审计交叉校验（账本 ↔ SESSION-STATE.md，不一致才告警）
- 上下文注入（重启后恢复上次对话上下文）

## 配置
```json
{ "enabled": true, "config": { "dingtalkUserId": "132028256339857868" } }
```

## 关联
- audit-trail-plugin（双源校验）、SESSION-STATE.md（勿移动）
