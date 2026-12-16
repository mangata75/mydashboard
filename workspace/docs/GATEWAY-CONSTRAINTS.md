# Gateway 约束清单

> 版本: 1.0  
> 更新: 2026-05-13  
> 来源: Dashboard Session 优化经验

---

## Session 路由限制

### 硬编码限制

Gateway 的 `resolveChatSendOriginatingRoute` 函数有硬编码限制：

```javascript
// Gateway 源码位置: gateway-cli-*.js
const CHANNEL_AGNOSTIC_SESSION_SCOPES = new Set([
  "main",      // ✓ 可以继承路由
  "direct",    // ✓ 可以继承路由
  "dm",        // ✓ 可以继承路由
  "group",     // ✓ 可以继承路由
  "channel",   // ✓ 可以继承路由
  "cron",      // ✓ 可以继承路由
  "run",       // ✓ 可以继承路由
  "subagent",  // ✗ 不能继承路由！
  "acp",       // ✗ 不能继承路由
  "thread",    // ✓ 可以继承路由
  "topic",     // ✓ 可以继承路由
]);

const CHANNEL_SCOPED_SESSION_SHAPES = new Set([
  "direct", "dm", "group", "channel"
]);
```

### 路由继承条件

```javascript
// 必须同时满足以下条件才能继承路由：
canInheritConfiguredMainRoute = 
  normalizedSessionScopeHead === configuredMainKey  // 'main' === 'main'
  && params.hasConnectedClient 
  && (isFromGatewayCliClient || !hasClientMetadata)
```

### 结论

| sessionKey 格式 | 能否继承路由 | 说明 |
|-----------------|-------------|------|
| `agent:main:main` | ✓ | 可以继承路由 |
| `agent:main:dashboard:main` | ✓ | 可以继承路由（main 格式） |
| `agent:main:ddingtalk:direct:xxx` | ✓ | 可以继承路由（channel scoped） |
| `agent:main:subagent:xxx` | ✗ | 不能继承路由（硬编码限制） |
| `agent:main:acp:xxx` | ✗ | 不能继承路由（硬编码限制） |

---

## Channel 限制

### webchat Channel

```javascript
// normalizeMessageChannel 函数
if (normalized === "webchat") return INTERNAL_MESSAGE_CHANNEL;

// webchat 会被转换为内部消息通道，不触发外部路由
```

### 可路由的 Channel

| Channel | 可路由 | 说明 |
|---------|--------|------|
| `ddingtalk` | ✓ | 钉钉 |
| `telegram` | ✓ | Telegram |
| `discord` | ✓ | Discord |
| `signal` | ✓ | Signal |
| `whatsapp` | ✓ | WhatsApp |
| `webchat` | ✗ | 内部通道，不路由 |

---

## 解决方案

### Dashboard 专用会话

```yaml
# Dashboard 专用会话
sessionKey: agent:main:dashboard:main
# ⚠️ sessionId 可能随会话重置变化，以 sessions.json 为准
sessionId: (以 sessions.json 中实际值为准)
deliveryContext:
  channel: ddingtalk
  to: ddingtalk:user:132028256339857868
  accountId: default
```

### 创建新会话的规则

1. **sessionKey 格式**: `agent:main:<scope>:<identifier>`
2. **scope 选择**: 使用 `main`、`direct`、`dashboard` 等可继承路由的类型
3. **避免使用**: `subagent`、`acp` 类型

---

## 诊断流程

### 问题：消息路由到错误的会话

```
1. 检查 sessionKey 格式
   □ 是否包含 :subagent: → 不能继承路由
   □ 是否包含 :acp: → 不能继承路由
   
2. 检查 deliveryContext
   □ channel 是否为 webchat → 不路由
   □ to 是否正确设置
   
3. 检查 Gateway 路由逻辑
   grep -rn "resolveChatSendOriginatingRoute" <gateway源码路径>
   
4. 确认解决方案
   □ 创建 main 格式的会话
   □ 或使用已有的 channel scoped 会话
```

### 问题：WebSocket 不推送消息

```
1. 检查订阅
   □ 是否订阅了正确的 sessionKey
   □ sessionKey 是否存在于 sessions.json
   
2. 检查事件类型
   □ 是否监听 session.message 事件
   □ 是否监听 chat 事件
   
3. 检查 client 模式
   □ client.mode 是否正确设置
   □ client.id 是否正确
```

---

## 相关文件

| 文件 | 说明 |
|------|------|
| `/root/.openclaw/agents/main/sessions/sessions.json` | Session store |
| `/root/.local/share/pnpm/global/5/.pnpm/openclaw@.../dist/gateway-cli-*.js` | Gateway 源码 |
| `docs/DESIGN.md` | Dashboard 技术设计 |
| `docs/CHANGELOG.md` | Dashboard 变更记录 |

---

## 更新日志

| 日期 | 内容 |
|------|------|
| 2026-05-13 | 初版：Session 路由限制、诊断流程 |
| 2026-05-14 | 补充：sessionId 不同步问题、deliveryContext 配置验证 |

---

## 2026-05-14 排查记录

### 问题现象

Dashboard 发送消息，钉钉会话收不到。

### 发现的问题

#### 1. sessionId 配置与实际不同步

| 位置 | sessionId | 状态 |
|------|-----------|------|
| GATEWAY-CONSTRAINTS.md 文档 | `965be3ee-d24b-4eff-b7af-4d633927e36f` | 文件不存在 |
| 实际会话文件 | `9bd3a861-6b11-4f50-a34f-1e8f053e71d7` | 39KB，正在使用 |
| sessions.json | `9bd3a861-6b11-4f50-a34f-1e8f053e71d7` | ✅ 正确 |

**根因**：文档记录了过期的 sessionId，但没有验证机制确保同步。

#### 2. deliveryContext.channel 未正确配置

```json
// 错误配置（sessions.json 中原有）
"deliveryContext": {"channel": "webchat"}

// 正确配置（需要路由到钉钉）
"deliveryContext": {
  "channel": "ddingtalk",
  "to": "ddingtalk:user:132028256339857868",
  "accountId": "default"
}
```

虽然 GATEWAY-CONSTRAINTS.md 已经记录了正确的配置，但 sessions.json 没有更新。

#### 3. server.mjs 变量引用错误

```
[Send] Error: sessionId is not defined
```

代码在日志中引用了未定义的 `sessionId` 变量（已删除但日志行保留）。

### 修复步骤

```bash
# 1. 更新 sessions.ts 中的 sessionId
# src/constants/sessions.ts
sessionId: '9bd3a861-6b11-4f50-a34f-1e8f053e71d7'

# 2. 更新 sessions.json 的 deliveryContext
python3 -c "
import json
data = json.load(open('/root/.openclaw/agents/main/sessions/sessions.json'))
data['agent:main:dashboard:main']['deliveryContext'] = {
    'channel': 'ddingtalk',
    'to': 'ddingtalk:user:132028256339857868',
    'accountId': 'default'
}
json.dump(data, open('/root/.openclaw/agents/main/sessions/sessions.json', 'w'), indent=2)
"

# 3. 修复 server.mjs 变量引用
# 删除错误的 sessionId 日志行

# 4. 重新构建并重启
npm run build
pkill -f "node server.mjs"
node server.mjs &
```

### 反省教训

#### 配置不同步的根因

1. **文档 ≠ 实际**
   - 文档记录了正确配置，但实际文件没有更新
   - 缺乏配置同步验证机制

2. **sessionKey 创建后未维护**
   - `agent:main:dashboard:main` 创建时可能配置正确
   - 但后续会话状态变化没有同步更新

#### 改进建议

1. **配置验证脚本**
   ```bash
   # 检查 sessionId 是否存在
   ls -la /root/.openclaw/agents/main/sessions/${sessionId}.jsonl
   
   # 检查 deliveryContext 是否正确
   jq '."agent:main:dashboard:main".deliveryContext' sessions.json
   ```

2. **Dashboard 启动时自检**
   ```javascript
   // server.mjs 启动时验证
   const sessionFile = `/root/.openclaw/agents/main/sessions/${sessionId}.jsonl`
   if (!existsSync(sessionFile)) {
     console.error('❌ sessionId 配置错误，文件不存在:', sessionFile)
   }
   ```

3. **文档与配置同步**
   - 每次修改 sessions.json 时，同步更新 GATEWAY-CONSTRAINTS.md
   - 或者用脚本从 sessions.json 自动生成文档片段