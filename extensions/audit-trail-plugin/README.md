# audit-trail-plugin — 审计账本

**版本**：0.2.0 · **状态**：✅ 启用 · **类型**：自研核心（dsh 插件层）

## 用途
append-only 审计账本（穷人版事件源）：记录**工具调用 / 记忆注入 / 压缩 / LLM 输入**留痕。
服务根因追溯与崩溃恢复双源校验，**不拦截、不改变任何行为**。

## 配置（openclaw.json → plugins.entries.audit-trail-plugin）
```json
{ "enabled": true, "config": { "toolResultTruncate": true, "truncateLimit": 8000 } }
```

## 挂载钩子
before_tool_call / after_tool_call / before_prompt_build / before_compaction /
after_compaction / llm_input / tool_result_persist / gateway_start

## 维护
- 账本位置：`workspace/memory/audit/YYYY-MM-DD.jsonl`
- 关联：recovery-plugin（重启交叉校验）、health-check-plugin.sh（格式不变量检查）
