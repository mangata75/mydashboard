# Subagent Optimizer Plugin

子 Agent 优化插件，提供心跳监控、错误恢复、Fork 缓存和资源清理功能。

## 功能

### 1. 心跳监控

- 每 30 秒检查子 agent 存活状态
- 超时检测：3 倍心跳间隔未响应视为超时
- 运行时间检查：超过 `runTimeoutSeconds` 时不标记 timeout（等待 OpenClaw 核心触发 ended 事件）

### 2. Fork 缓存

- 计算 prompt 前缀 hash
- 检测可复用的缓存
- 最多保留 100 条缓存记录

### 3. 错误恢复

- 记录子 agent 结束状态（ok/error/timeout）
- 为后续分析提供数据

### 4. 资源清理

| Hook | 触发时机 | 作用 |
|------|----------|------|
| `gateway_stop` | Gateway 关闭 | 清理所有资源 |
| `agent_end` | 对话结束 | 清理活跃子 agent 记录 |
| `session_end` | 会话结束 | 清理活跃子 agent 记录 |

## 配置

```json
{
  "enabled": true,
  "maxConcurrent": 3,
  "heartbeatIntervalSeconds": 30,
  "errorRecoveryEnabled": true,
  "forkCacheEnabled": true
}
```

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `enabled` | boolean | true | 是否启用插件 |
| `maxConcurrent` | number | 3 | 最大并发子 agent 数 |
| `heartbeatIntervalSeconds` | number | 30 | 心跳检查间隔（秒） |
| `errorRecoveryEnabled` | boolean | true | 是否启用错误恢复 |
| `forkCacheEnabled` | boolean | true | 是否启用 Fork 缓存 |

## Hooks

| Hook | 功能 | 钉钉支持 |
|------|------|----------|
| `subagent_spawning` | 并发控制 | ❌ 不支持 |
| `subagent_spawned` | 心跳注册 | ✅ 支持 |
| `subagent_ended` | 错误恢复 | ✅ 支持 |
| `before_prompt_build` | Fork 缓存 | ✅ 支持 |
| `gateway_stop` | 资源清理 | ✅ 支持 |
| `agent_end` | 对话结束清理 | ✅ 支持 |
| `session_end` | 会话结束清理 | ✅ 支持 |

## 渠道限制

### `subagent_spawning` 不支持的场景

`subagent_spawning` hook 需要**渠道插件支持 thread 模式**。以下渠道不支持：

| 渠道 | thread 支持 | subagent_spawning |
|------|-------------|-------------------|
| Discord | ✅ | ✅ |
| 飞书 | ✅ | ✅ |
| 钉钉 | ❌ | ❌ |
| Telegram | ❌ | ❌ |
| WhatsApp | ❌ | ❌ |

**替代方案**：并发控制通过配置层的 `agents.defaults.subagents.maxConcurrent` 实现。

## 已知问题

### 1. `subagent_ended` 触发延迟

**现象**：子 agent 完成后，`subagent_ended` hook 可能延迟 5-7 分钟触发。

**原因**：OpenClaw 核心的内部调度机制，无法从插件层面解决。

**影响**：心跳监控可能在 ended 触发前检测到"超时"。

**解决方案**：插件已添加运行时间检查，超过 `runTimeoutSeconds` 时不标记 timeout。

### 2. 单例保护触发多次

**现象**：日志中出现多次 "Already registered, skipping duplicate registration"。

**原因**：OpenClaw 在 Gateway 启动时可能多次加载插件。

**影响**：无影响，单例保护正常工作。

## 架构

```
┌─────────────────────────────────────────────────────────────────┐
│                      OpenClaw Gateway                            │
├─────────────────────────────────────────────────────────────────┤
│  Plugin Registry                                                │
│  ├── subagent-optimizer (本插件)                                │
│  └── memory-tdai (记忆管理)                                     │
├─────────────────────────────────────────────────────────────────┤
│  Hook Runner                                                    │
│  ├── subagent_spawned → 注册到 activeSubagents                  │
│  ├── subagent_ended → 更新状态                                  │
│  ├── before_prompt_build → Fork 缓存                            │
│  ├── agent_end → 清理资源                                       │
│  └── session_end → 清理资源                                     │
├─────────────────────────────────────────────────────────────────┤
│  Heartbeat Monitor (setInterval 30s)                            │
│  ├── 检查运行时间                                                │
│  └── 检查心跳超时                                                │
└─────────────────────────────────────────────────────────────────┘
```

## 文件结构

```
/root/.openclaw/extensions/subagent-optimizer/
├── index.ts              # 插件主文件
├── openclaw.plugin.json  # 插件配置 schema
├── package.json          # Node.js 包配置
└── README.md             # 本文档
```

## 开发日志

| 日期 | 版本 | 变更 |
|------|------|------|
| 2026-04-13 | 1.0.0 | 初始版本 |
| 2026-04-13 | 1.1.0 | 添加 agent_end/session_end hooks |
| 2026-04-13 | 1.2.0 | 修复心跳超时误报问题 |

## 相关配置

### openclaw.json 中的 subagent 配置

```json
{
  "agents": {
    "defaults": {
      "contextTokens": 200000,
      "timeoutSeconds": 300,
      "subagents": {
        "maxConcurrent": 3,
        "maxSpawnDepth": 2,
        "maxChildrenPerAgent": 13,
        "archiveAfterMinutes": 60,
        "runTimeoutSeconds": 600
      }
    }
  },
  "plugins": {
    "allow": ["subagent-optimizer"],
    "entries": {
      "subagent-optimizer": {
        "enabled": true,
        "config": {
          "maxConcurrent": 3,
          "heartbeatIntervalSeconds": 30,
          "errorRecoveryEnabled": true,
          "forkCacheEnabled": true
        }
      }
    }
  }
}
```

## License

MIT
