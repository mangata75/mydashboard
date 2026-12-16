---
name: session-router
description: 主会话路由器。当用户发送消息时，分辨对话类型并路由到对应子会话。
---

# Session Router

主会话的路由决策流程。

## 路由流程

```
用户消息 → main → 分辨类型 → 执行或分配 → 接收结果 → 回复用户
```

## Step 1：分辨对话类型

检查消息内容，匹配以下关键词：

| 类型 | 触发词 | 示例 |
|------|--------|------|
| select | 查询、日志、分析、错误、查一下、统计 | "查一下昨天的错误日志" |
| claude | 开发、写代码、实现、重构、bug、功能、接口、模块 | "开发一个新接口" |
| dingdingtalk | 钉钉、ddingtalk | "发送钉钉消息" |
| dashboard | （默认兜底） | 其他日常对话 |

如果同时匹配多个，按优先级选择：`claude > select > dingdingtalk > dashboard`

## Step 2：执行路由

### 情况 A：匹配到子会话类型

1. 读取 `sessions/router-state.json` 检查子会话是否已创建。
2. 如果 `sessionKey` 为 null，调用 `sessions_spawn` 创建子会话：
   ```
   sessions_spawn(
     label="main:select",
     mode="session",
     thread=true,
     task="你是查询分析助手..."
   )
   ```
3. 更新 `router-state.json` 记录 `sessionKey`。
4. 调用 `sessions_send` 将用户请求发送给子会话：
   ```
   sessions_send(
     sessionKey="<子会话的sessionKey>",
     message="<用户原始请求>"
   )
   ```
5. 等待子会话返回结果。
6. 将结果整理后回复用户。

### 情况 B：未匹配（fallback=main）

由 main 自己处理：
- 日常对话直接回复
- 简单任务直接执行
- 不需要创建子会话

## Step 3：子会话返回格式

子会话应返回结构化结果：

```json
{
  "success": true,
  "result": "查询结果摘要",
  "details": "详细数据（可选）",
  "action": "已执行的操作（可选）"
}
```

main 接收后，用自然语言整理回复用户。

## 子会话配置

读取 `sessions/router-sessions.yaml` 获取：
- `trigger_words`: 触发词列表
- `model`: 使用的模型
- `system_prompt_append`: 追加的 system prompt

## 状态管理

### 启动时检查

```
main 启动 → 读取 router-state.json → 检查各子会话 sessionKey
  ↓
如果 sessionKey 为 null → 标记为 inactive
如果 sessionKey 有值 → 调用 sessions_list 验证是否存活
  ↓
更新 router-state.json 状态
```

### 子会话异常处理

| 异常 | 处理 |
|------|------|
| sessions_send 失败 | 重新创建子会话，更新 sessionKey |
| 子会话超时 | 告知用户"正在处理中，稍后回复" |
| 子会话崩溃 | main 接管任务，执行后回复 |

## 注意事项

- 子会话是长期存在的，不要每次都重新创建
- sessionKey 要持久化到 router-state.json，重启后能恢复
- main 是用户唯一接触的入口，所有回复必须经过 main
- 子会话不应该直接回复用户，只能返回结果给 main
