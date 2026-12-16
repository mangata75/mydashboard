# 事件驱动解耦集成方案

## 架构图

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              OpenClaw 系统                                   │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│   ┌─────────────────────┐          ┌─────────────────────────────────────┐  │
│   │  memory-tdai        │          │  Python 优化层 (我们的系统)          │  │
│   │  (TypeScript)       │          │  (Python)                           │  │
│   │                     │          │                                     │  │
│   │  ┌───────────────┐  │          │  ┌─────────────────────────────┐   │  │
│   │  │ auto-recall   │──┼──HTTP───▶│  │ bridge_server.py            │   │  │
│   │  │ (核心逻辑)    │  │  事件    │  │  • 语义检索增强              │   │  │
│   │  └───────────────┘  │          │  │  • Prompt 缓存状态           │   │  │
│   │                     │          │  │  • 记忆压缩                  │   │  │
│   │  ┌───────────────┐  │          │  └─────────────────────────────┘   │  │
│   │  │ auto-capture  │──┼──HTTP───▶│                                     │  │
│   │  │ (核心逻辑)    │  │  事件    │  ┌─────────────────────────────┐   │  │
│   │  └───────────────┘  │          │  │ 语义检索/缓存/压缩模块        │   │  │
│   │                     │          │  └─────────────────────────────┘   │  │
│   └─────────────────────┘          └─────────────────────────────────────┘  │
│                                                                             │
│   特点：                                                                     │
│   • TDAI 核心完全不变                                                       │
│   • 通过 HTTP API 事件通信                                                  │
│   • 完全解耦，可独立升级                                                     │
│   • Python 层可随时重启不影响 TDAI                                          │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 集成步骤

### 步骤 1：启动 Python Bridge Server

```bash
# 启动 Bridge 服务器（后台运行）
python3 /root/.openclaw/workspace/memory_automation/bridge_server.py --start &

# 或者使用守护进程模式
nohup python3 /root/.openclaw/workspace/memory_automation/bridge_server.py --start > /dev/null 2>&1 &
```

验证服务：
```bash
curl http://127.0.0.1:19876/api/v1/health
# 返回: {"status": "healthy", "optimizer_ready": true, ...}
```

### 步骤 2：复制 TypeScript Bridge 客户端

将 `python-bridge.ts` 复制到 memory-tdai 项目：

```bash
cp /root/.openclaw/workspace/memory_automation/python-bridge.ts \
   ~/.openclaw/extensions/memory-tdai/src/utils/
```

### 步骤 3：修改 memory-tdai 源码（最小改动）

#### 3.1 在 `auto-recall.ts` 中添加 Bridge 调用

```typescript
// ~/.openclaw/extensions/memory-tdai/src/hooks/auto-recall.ts

// 1. 导入 Bridge
import { getPythonBridge, initPythonBridge } from '../utils/python-bridge';

// 2. 在 performAutoRecall 函数末尾添加：
export async function performAutoRecall(params: {...}): Promise<RecallResult | undefined> {
  // ... 原有的 TDAI 逻辑（完全不变）...
  const tdaiResult = await searchMemories(...);
  
  // 3. 【新增】调用 Python Bridge 进行增强
  try {
    const bridge = await initPythonBridge();
    if (bridge) {
      const pythonResult = await bridge.onRecallCompleted({
        userText: userText,
        tdaiMemories: memoryLines,  // TDAI 返回的记忆
        sessionKey: sessionKey
      });
      
      if (pythonResult.success && pythonResult.data?.enhanced_memories) {
        // 合并增强后的记忆
        memoryLines = pythonResult.data.enhanced_memories.map(m => m.content);
        
        // 记录优化效果
        console.log('[PythonBridge] Memories enhanced:', {
          promptCache: pythonResult.data.prompt_cache,
          optimizationApplied: true
        });
      }
    }
  } catch (e) {
    // Bridge 失败不影响 TDAI 正常运行
    console.warn('[PythonBridge] Enhancement failed:', e);
  }
  
  // ... 继续原有的 TDAI 逻辑 ...
}
```

#### 3.2 在 `auto-capture.ts` 中添加 Bridge 调用

```typescript
// ~/.openclaw/extensions/memory-tdai/src/hooks/auto-capture.ts

import { getPythonBridge } from '../utils/python-bridge';

// 在 performAutoCapture 中，捕获完成后添加：
export async function performAutoCapture(params: {...}): Promise<AutoCaptureResult> {
  // ... 原有的 TDAI 逻辑（完全不变）...
  
  // 【新增】通知 Python Bridge
  try {
    const bridge = getPythonBridge();
    if (bridge) {
      await bridge.onCapture({
        message: originalUserText || '',
        role: 'user',
        sessionKey: sessionKey
      });
    }
  } catch {
    // 静默失败
  }
  
  return result;
}
```

### 步骤 4：添加 systemd 服务（可选）

创建 `/etc/systemd/system/memory-bridge.service`：

```ini
[Unit]
Description=Memory Optimization Bridge Server
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/root/.openclaw/workspace
ExecStart=/usr/bin/python3 /root/.openclaw/workspace/memory_automation/bridge_server.py --start
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

启用服务：
```bash
systemctl enable memory-bridge
systemctl start memory-bridge
```

---

## API 文档

### Bridge Server API

#### 1. 健康检查
```
GET /api/v1/health
Response: {"status": "healthy", "optimizer_ready": true, "session_active": true}
```

#### 2. 记忆召回事件
```
POST /api/v1/events/recall
Body: {
  "user_text": "用户输入",
  "tdai_memories": [{"content": "...", "score": 0.8}],
  "session_key": "..."
}
Response: {
  "success": true,
  "enhanced_memories": [...],
  "prompt_cache": {"enabled": true, "hit_rate": 85, "tokens_saved": 10000}
}
```

#### 3. 记忆捕获事件
```
POST /api/v1/events/capture
Body: {
  "message": "消息内容",
  "role": "user|assistant",
  "session_key": "..."
}
Response: {
  "success": true,
  "memory_count": 3,
  "compression": {...}
}
```

#### 4. 上下文压缩检查
```
POST /api/v1/events/compress
Body: {
  "context_text": "当前上下文",
  "session_key": "..."
}
Response: {
  "success": true,
  "compressed": true,
  "record": {"original_tokens": 1000, "compressed_tokens": 200, "ratio": 5.0}
}
```

#### 5. 获取统计
```
GET /api/v1/stats
Response: {
  "success": true,
  "stats": {
    "prompt_cache": {...},
    "vector_search": {...},
    "compression": {...}
  }
}
```

---

## 优势

| 特性 | 说明 |
|------|------|
| **完全解耦** | TDAI 核心代码零侵入，只添加事件监听 |
| **故障隔离** | Python Bridge 失败不影响 TDAI 运行 |
| **独立升级** | 可以单独重启 Python 服务而不影响 OpenClaw |
| **语言无关** | HTTP API 可以被任何语言调用 |
| **可观测** | 通过 `/api/v1/stats` 实时监控优化效果 |

---

## 监控与调试

```bash
# 查看 Bridge 状态
curl http://127.0.0.1:19876/api/v1/health

# 查看优化统计
curl http://127.0.0.1:19876/api/v1/stats | jq

# 查看日志
tail -f ~/.openclaw/memory_optimization/daemon.log

# 测试 recall 事件
curl -X POST http://127.0.0.1:19876/api/v1/events/recall \
  -H "Content-Type: application/json" \
  -d '{"user_text": "测试", "tdai_memories": []}'
```

---

## 下一步

1. **启动 Bridge Server**
2. **修改 TDAI 源码**（按照上面的代码）
3. **重启 OpenClaw**
4. **验证集成效果**

需要我帮你完成哪一步？