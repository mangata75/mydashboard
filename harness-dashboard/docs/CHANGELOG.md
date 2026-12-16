# Dashboard 优化 - 变更记录

> 版本: v2.0  
> 日期: 2026-05-13  
> Harness Phase: Ship

---

## 变更摘要

**本次优化**：
1. 前端固定使用 Dashboard 专用会话
2. 移除会话列表，全屏聊天界面
3. 使用 ui-ux-pro-max Skill 优化样式

---

## 2026-05-14 补充修复

### 问题：消息无法路由到钉钉

**根因**：
1. `sessionId` 配置与实际会话文件不同步
2. `deliveryContext.channel = "webchat"` 导致不路由（webchat 是内部通道）
3. `server.mjs` 变量引用错误 `[Send] Error: sessionId is not defined`

**修复**：
1. 更新 `src/constants/sessions.ts` 的 sessionId 为实际值
2. 更新 `sessions.json` 的 `deliveryContext` 为：
   ```json
   {
     "channel": "ddingtalk",
     "to": "ddingtalk:user:132028256339857868",
     "accountId": "default"
   }
   ```
3. 修复 `server.mjs` 变量引用错误

**教训**：
- 配置文档 ≠ 实际配置，需要验证机制
- sessionId 会随会话重置变化，应以 `sessions.json` 为准

---

## 文件变更

| 文件 | 变更类型 | 说明 |
|------|---------|------|
| `src/constants/sessions.ts` | 新增 | Dashboard 会话常量 |
| `src/pages/ChatPage.tsx` | 修改 | 移除会话列表，全屏布局 |
| `src/hooks/useChat.ts` | 修改 | 固定 Dashboard 会话 |
| `src/components/chat/MessageHistory.tsx` | 修改 | 优化消息气泡样式 |
| `src/components/chat/MessageInput.tsx` | 修改 | 优化输入框样式 |

---

## 新增文件

### src/constants/sessions.ts

```typescript
export const DASHBOARD_SESSION = {
  key: 'agent:main:dashboard:main',
  // ⚠️ sessionId 以 sessions.json 实际值为准，可能随会话重置变化
  sessionId: '(以实际为准)',
  displayName: 'Dashboard 控制台',
  channel: 'webchat', // 前端标识，实际路由由 deliveryContext 决定
}
```

> **注意**: sessionId 需要与 `/root/.openclaw/agents/main/sessions/sessions.json` 中 `agent:main:dashboard:main` 的值同步。

---

## 修改文件

### ChatPage.tsx

**移除**:
- `<SessionList>` 组件导入和使用
- 左侧会话列表布局 `<div className="w-72">`

**新增**:
- 导入 `DASHBOARD_SESSION` 常量
- 固定 Dashboard 会话的 useEffect
- 全屏聊天布局

### useChat.ts

**修改**:
- `currentSessionId` 固定为 Dashboard sessionId
- `sendMessage` 始终使用 Dashboard sessionId
- `selectSession` 忽略参数，固定 Dashboard

---

## 样式变更

### 消息气泡

**用户消息**:
```css
background: linear-gradient(135deg, #ff6b9d to #c44569)
border-radius: 16px 16px 4px 16px
box-shadow: 0 4px 15px rgba(255, 107, 157, 0.3)
```

**AI 消息**:
```css
background: rgba(255, 255, 255, 0.06)
backdrop-filter: blur(12px)
border: 1px solid rgba(255, 255, 255, 0.1)
border-radius: 16px 16px 16px 4px
```

### 输入框

```css
background: rgba(255, 255, 255, 0.06)
backdrop-filter: blur(16px)
border: 1px solid rgba(255, 255, 255, 0.15)
focus-border: rgba(255, 107, 157, 0.5)
focus-ring: rgba(255, 107, 157, 0.1)
```

---

## 验收确认

- [x] 前端自动连接 Dashboard 会话
- [x] 会话列表已移除
- [x] 聊天窗口全屏
- [x] 发送消息功能正常
- [x] 实时消息接收正常
- [x] 样式与现有页面一致

---

## 部署信息

**服务地址**: http://124.223.47.157:51015/  
**访问路径**: http://124.223.47.157:51015/ce227f255d9f067f9e3a431a4f4d3b40d69fe720ae47ee72b4a15cf55310f311/  
**Session Key**: `agent:main:dashboard:main`