# harness-guard-plugin — Harness 流程守卫

**版本**：1.0.0 · **状态**：✅ 启用 · **类型**：自研核心（dsh 插件层）

## 用途
强制 Agent Development Harness 的**阶段顺序**：Plan → Execute → Verify → Ship，
防止跳阶段执行（如未验证就交付）。

## 配置
```json
{ "enabled": true }
```
挂载 before_dispatch 钩子（流程顺序约束 + 守卫）。

## 维护
- 扩展方向（来自 Codex 借鉴候选）：LLM 评审式审批 + fail-closed + 拒绝熔断
