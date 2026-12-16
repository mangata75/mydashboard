# Plugin 开发规范

> OpenClaw Plugin 开发的标准结构和内容规范

---

## 文件结构

```
extensions/{plugin-name}/
├── openclaw.plugin.json   # 插件配置（必须）
├── index.ts               # 入口文件（必须）
├── src/                   # 源代码目录
│   ├── {module-1}.ts
│   └── {module-2}.ts
├── dist/                  # 编译输出（自动生成）
├── package.json           # Node.js 配置
├── tsconfig.json          # TypeScript 配置
└── README.md              # 插件文档
```

---

## openclaw.plugin.json 规范

```json
{
  "id": "{plugin-name}",
  "name": "{显示名称}",
  "version": "{语义化版本}",
  "description": "{插件描述}",
  "main": "dist/index.js",
  "author": "{作者}",
  "license": "MIT",
  "keywords": ["openclaw", "plugin", "{关键词}"],
  "engines": {
    "openclaw": ">=2026.0.0"
  }
}
```

---

## 入口文件规范

### 基本结构

```typescript
import { definePluginEntry } from "openclaw/plugin-sdk/core";

export default definePluginEntry({
  id: "{plugin-name}",
  name: "{Plugin Name}",
  description: "{Plugin description}",
  
  register: (api) => {
    // 注册 hooks
    api.on("before_dispatch", handler, { priority: 100 });
    api.on("before_prompt_build", handler);
    api.on("agent_end", handler);
  }
});
```

### Hook 类型

| Hook | 触发时机 | 用途 |
|------|---------|------|
| `before_dispatch` | 消息分发前 | 拦截命令、修改消息 |
| `before_prompt_build` | 构建 prompt 前 | 注入上下文、修改 query |
| `agent_end` | Agent 完成后 | 后处理、记录、通知 |

### Handler 签名

```typescript
// before_dispatch
async function handler(event, ctx): Promise<{ handled?: boolean; text?: string } | undefined> {
  // event: { content, sessionKey, channel, senderId, ... }
  // ctx: { channelId, accountId, conversationId, ... }
  
  // 返回 undefined = 不拦截，继续执行
  // 返回 { handled: true, text: "..." } = 拦截并返回消息
}

// before_prompt_build
async function handler(event, ctx): Promise<void> {
  // event: { query, memories, tools, ... }
  // 可以修改 event.memories 注入上下文
}

// agent_end
async function handler(event, ctx): Promise<void> {
  // event: { result, sessionKey, ... }
  // 用于后处理、记录、通知
}
```

---

## 优先级规范

| 优先级范围 | 用途 |
|-----------|------|
| 1-99 | 系统级（内部使用） |
| 100-199 | 拦截类（命令拦截、权限检查） |
| 200-299 | 修改类（上下文注入、消息转换） |
| 300-399 | 记录类（日志、统计） |

---

## 最佳实践

### 1. Hook 注册

```typescript
// ✅ 正确：使用 definePluginEntry
export default definePluginEntry({
  id: "my-plugin",
  register: (api) => {
    api.on("before_dispatch", handler, { priority: 100 });
  }
});

// ❌ 错误：直接导出
export { handler };
```

### 2. 异步处理

```typescript
// ✅ 正确：异步 handler
api.on("before_dispatch", async (event, ctx) => {
  const result = await someAsyncOperation();
  return { handled: true, text: result };
});

// ❌ 错误：同步阻塞
api.on("before_dispatch", (event, ctx) => {
  const result = blockingOperation(); // 阻塞事件循环
  return { handled: true, text: result };
});
```

### 3. 错误处理

```typescript
api.on("before_dispatch", async (event, ctx) => {
  try {
    const result = await riskyOperation();
    return { handled: true, text: result };
  } catch (error) {
    console.error("[my-plugin] Error:", error);
    // 返回 undefined 让消息继续执行
    return undefined;
  }
});
```

### 4. 日志规范

```typescript
// ✅ 正确：带插件前缀
console.log("[my-plugin] Operation started");
console.error("[my-plugin] Error:", error);

// ❌ 错误：无前缀
console.log("Operation started");
```

---

## 质量检查清单

- [ ] openclaw.plugin.json 包含必需字段
- [ ] 使用 definePluginEntry 定义入口
- [ ] Hook handler 正确处理异步
- [ ] 错误处理不会阻塞消息流程
- [ ] 日志带插件前缀
- [ ] 无硬编码敏感信息
- [ ] TypeScript 编译无错误
- [ ] package.json 包含依赖声明
