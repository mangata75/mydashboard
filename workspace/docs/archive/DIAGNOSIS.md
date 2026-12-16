# 记忆系统诊断方案手册

## 快速开始
```bash
python3 /root/.openclaw/workspace/memory_diagnosis.py
```

## 问题定位流程图

```
用户报告问题
    │
    ├──→ 运行诊断脚本
    │       │
    │       ├─ 绿色 ✓ 通过 → 下一项
    │       └─ 红色 ✗ 失败 → 查看对应章节
    │
    └──→ 查看实时日志
            openclaw gateway logs -f
```

---

## 模块 1: Tdai 向量系统

### 检查点
- [ ] 数据库存在 (vectors.db)
- [ ] 向量表存在 (l1_vec_*)  
- [ ] L1 记忆有向量 (覆盖率 100%)
- [ ] Embedding 配置正确

### 常见问题
**问题**: "向量覆盖率不是 100%"
```
L1 记忆数: 100
向量索引: 95
覆盖率 95%
```
**原因**: 写入时 onnx 服务不可用，写入零向量
**解决**: 重启 Gateway 让服务重新加载模型，或直接删除无向量记录重新生成

**问题**: "embedding 维度不匹配"
**原因**: 模型配置改变
**解决**: 删除 l1_vec 表重建索引

### 手动验证命令
```python
# 查看向量数量对比
SELECT COUNT(*) FROM l1_records;
SELECT COUNT(*) FROM l1_vec_rowids;
```

---

## 模块 2: L0 对话记录

### 检查点
- [ ] l0_conversations 表有记录
- [ ] 最新对话时间正确

### 常见问题
**问题**: "L0 记录为空"
**原因**: 
1. auto-capture 未开启
2. 插件未注册
3. Gateway 未启动

**解决**: 检查 extensions/memory-tdai/config.json 中 capture.enabled

---

## 模块 3: L1 情景记忆

### 检查点
- [ ] l1_records 有记录
- [ ] 记录类型分布合理
- [ ] 内容不为空

### 常见问题
**问题**: "没有新记忆生成"
**原因**: 
1. extractor 没提取到
2. pipeline 失败
3. 写入 L2 而不是 L1

**验证**: 查看 capture 日志
```bash
grep "\[memory-tdai\] \[capture\]" /path/to/logs
```

---

## 模块 4: RRF 召回链路

### 检查点
- [ ] ONNX 模型文件存在
- [ ] Python embedding 正常
- [ ] 向量检索能返回结果

### 常见问题
**问题**: "召回结果为空"
**排查步骤**:
1. 测试 embedding 生成是否正常
2. 检查 vectors.db 是否有数据
3. 查看 recall 日志是否有错误

**问题**: "召回结果不相关"
**原因**: 向量相似度阈值过高/过低，或模型不适合
**解决**: 调整 recall.strategy 配置

---

## 模块 5: memory-4layer (Skill)

### 检查点
- [ ] l1_store.json 存在
- [ ] l2_profile.json 存在

### 注意
这个模块是独立的，不影响 Tdai 的 RRF 召回
- 用于 /memory 命令手动管理
- 不参与自动上下文注入

---

## 模块 6: 上下文注入验证

### 如何验证注入成功
1. **查看日志**
```bash
openclaw gateway logs -f | grep "Recall complete"
```

2. **检查注入内容长度**
```
appendSystemContext=XXX chars
```

3. **查看最终 prompt** (需要调试模式)
```javascript
// 在 auto-recall.ts 中添加
console.log("DEBUG-PROMPT:", JSON.stringify(event.messages));
```

---

## 数据一致性检查

### Tdai vs memory-4layer
```
Tdai (vectors.db):
  - 用于自动召回 (RRF)
  - 实时更新
  - 使用 ONNX 向量

memory-4layer (JSON):
  - 用于手动管理 (/memory 命令)
  - 独立存储
  - 使用 TF-IDF
```

**两者数据不通！** 修改一边不影响另一边。

---

## 紧急修复方案

### 方案 A: 重建所有向量
```bash
# 1. 备份数据库
cp vectors.db vectors.db.backup

# 2. 删除向量表 (需要 sqlite-vec 环境)
# 在 Node.js 环境中执行
DROP TABLE l1_vec;

# 3. 重启 Gateway 会自动重建
```

### 方案 B: 清空 L0 重新捕获
```sql
DELETE FROM l0_conversations;
DELETE FROM l0_vec_rowids;
```

---

## 联系
如有问题，查看：
1. 诊断脚本输出
2. Gateway 实时日志
3. 本手册对应章节
