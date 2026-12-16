# Memory-TDAI 系统测试报告

> 测试时间: 2026-04-14 11:28:52

---

## 测试结果汇总

### 1. 数据层测试

| 项目 | 结果 | 数值 | 状态 |
|------|------|------|------|
| JSONL 总记录 | 279 条 | 分布在 13 个文件 | - |
| SQLite L1 记录 | 146 条 | - | - |
| SQLite QA 记录 | 638 条 | - | - |
| 时间戳异常 | 3 条 | 1970 年 L4 迁移记录 | ⚠️ |
| JSONL vs SQLite | record_id 不匹配 | 字段名可能不同 | ⚠️ |

---

### 2. 向量覆盖率

| 项目 | 记录数 | 向量数 | 覆盖率 | 状态 |
|------|--------|--------|--------|------|
| L0 向量 | 2672 | 1227 | 45.9% | ⚠️ 偏低（可能已禁用） |
| L1 向量 | 146 | 146 | 100.0% | ✅ 正常 |
| QA 向量 | 638 | 641 | 100.5% | ✅ 正常 |

**说明**：L0 向量覆盖率低可能是因为 `l0_vec` 写入已禁用（参考 auto-capture.ts），不影响核心功能。

---

### 3. ONNX Embedding 服务

| 项目 | 结果 | 状态 |
|------|------|------|
| 进程状态 | 存在 (PID 177312) | ✅ |
| 端口监听 | 8099 未监听 | ❌ |
| 健康检查 | 无响应 | ❌ |
| 单条 Embedding | Connection refused | ❌ |
| 批量 Embedding | Connection refused | ❌ |

**严重问题**：ONNX 服务进程存在但端口未监听，无法处理向量请求！

---

### 4. Pipeline 状态

| 项目 | 结果 | 状态 |
|------|------|------|
| Session 数量 | 9 个 | - |
| 主会话 Cursor | 2026-04-14 10:42:43 | ✅ |
| Cron 会话 Cursor | 正常 | ✅ |

---

### 5. 定时任务配置

| 项目 | 结果 | 状态 |
|------|------|------|
| SessionKey 重复 | 0 个 | ✅ |
| 定时任务数 | 6 个 | - |

---

### 6. 消息统计

| 项目 | 数量 |
|------|------|
| L0 总消息数 | 2985 条 |
| 今日消息 (04-14) | 143 条 |

---

### 7. FTS 索引

| 项目 | 结果 | 状态 |
|------|------|------|
| L1 FTS 索引 | 123/146 (差距 23) | ⚠️ 不完整 |
| L0 FTS 索引 | 2671/2672 (差距 1) | ⚠️ 基本完整 |

---

## 发现的问题

### ❌ 严重问题

1. **ONNX 服务端口未监听**
   - 进程存在但端口 8099 未开放
   - 可能原因：服务启动失败、配置错误
   - 影响：无法生成新的向量，Pipeline 可能阻塞

### ⚠️ 警告

1. **时间戳异常记录 3 条**
   - L4 迁移记录使用 1970 年时间戳
   - 不影响核心功能

2. **L1 FTS 索引不完整**
   - 差距 23 条
   - 可能需要重建索引

---

## 修复建议

### 优先级 1：修复 ONNX 服务

```bash
# 1. 检查 ONNX 服务日志
tail -100 /root/.openclaw/memory-tdai/onnx_server.log

# 2. 重启 ONNX 服务
kill 177312
cd /root/.openclaw/memory-tdai
nohup python3 onnx_server.py > onnx_server.log 2>&1 &

# 3. 验证服务正常
sleep 3
curl -s http://localhost:8099/health
```

### 优先级 2：重建 L1 FTS 索引

```bash
python3 << 'EOF'
import sqlite3
conn = sqlite3.connect('/root/.openclaw/memory-tdai/vectors.db')
cursor = conn.cursor()
cursor.execute('INSERT INTO l1_fts(l1_fts) VALUES("rebuild")')
conn.commit()
conn.close()
print('✅ L1 FTS 索引重建完成')
EOF
```

---

## 测试总结

| 类别 | 通过 | 警告 | 失败 |
|------|------|------|------|
| 数据层 | 2 | 2 | 0 |
| 向量覆盖 | 2 | 1 | 0 |
| ONNX 服务 | 0 | 0 | 5 |
| Pipeline | 2 | 0 | 0 |
| FTS 索引 | 0 | 2 | 0 |

**总结**：❌ 存在严重失败（ONNX 服务不可用）

---

*测试工具：memory-test skill*
*测试时间：2026-04-14 11:28*
