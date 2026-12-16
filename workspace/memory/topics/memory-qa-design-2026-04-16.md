# memory-qa 架构设计讨论

> 日期: 2026-04-16
> 参与者: 思超、小思

---

## 一、核心设计理念

### 1.1 与 memory-tdai 的区别

| 维度 | memory-tdai | memory-qa |
|------|-------------|-----------|
| 原子单位 | L1 记忆片段（多轮归纳） | QA 问答对（单轮交互） |
| L1 定义 | 完整记忆内容 | 场景索引（只有概览） |
| 详情存储 | 在 L1 里 | 在 QA 层里 |
| 检索方式 | 一次返回完整内容 | 三层渐进式展开 |

### 1.2 要解决的核心问题

1. **Token 消耗高** - tdai L1 返回完整内容，5条约 800-1000 tokens
2. **缺少渐进式披露** - 用户无法选择是否展开详情
3. **检索不连贯** - tdai 返回的记忆片段孤立，缺少上下文

---

## 二、数据结构

### 2.1 QA 结构

```typescript
interface QA {
  id: string;
  question: string;           // 用户问题
  answer: string;             // AI 回答摘要
  full_context?: string;      // 完整上下文
  source_message_ids: string[];
  scene_id?: string;
  keywords: string[];
  priority: number;
  type: "qa" | "instruction" | "preference";
  timestamps: string[];
  createdAt: string;
}
```

### 2.2 L1 索引结构

```typescript
interface L1Index {
  id: string;
  scene_name: string;         // 场景标题
  summary: string;            // 概述
  keywords: string[];         // 关键词（合并）
  qa_ids: string[];           // 关联的 QA ID
  qa_count: number;
  priority: number;
  time_range: { start, end };
  createdAt: string;
}
```

---

## 三、三层渐进式检索

```
用户查询
    │
    ▼
第一层：L1 概览检索
返回：场景名称 + 概述 + 关键词 + QA数量
Token: 约 40-50 tokens/场景
    │
    │ 用户选择场景
    ▼
第二层：QA 列表检索
返回：该场景下所有 QA 的摘要
Token: 约 30-50 tokens/QA
    │
    │ 用户选择 QA
    ▼
第三层：QA 详情检索
返回：完整上下文 + 关键词 + 来源消息
Token: 约 100-200 tokens/QA
```

**Token 节省**：约 75%（如果用户只需要看一小部分）

---

## 四、关键技术决策

### 4.1 QA 生成时机

**决策**：混合方案
- 简单问答 → 实时生成（规则提取）
- 复杂讨论 → 批量生成（LLM 提取）

### 4.2 L1 聚合时机

**决策**：场景关闭时聚合
- 避免频繁 LLM 调用
- 索引一旦生成就**冻结**，新增 QA 创建新 L1

### 4.3 索引生成方式

**决策**：LLM 全权负责
- 生成 scene_name、summary、keywords
- 风险：LLM 可能"脑补"不存在的内容
- 缓解：scene_name 必须包含时间戳

### 4.4 场景边界检测（待解决）

**困难**：没有标准答案

**渐进式方案**：
- Phase 1：时间窗口（30分钟一个场景）
- Phase 2：语义检测（关键词重合度骤降）
- Phase 3：LLM 判断

**当前状态**：没有完美方案，建议先上 Phase 1 验证

---

## 五、与 memory-tdai 的关系

### 5.1 定位

memory-qa 是**增强层**，不是替代：
- memory-tdai 负责 L0-L3 完整架构
- memory-qa 补充三层渐进式披露 + 低 Token 消耗

### 5.2 L2 层讨论

**观点 A**：删除 L2（用户倾向）
- L1 已承担场景归纳功能
- 减少复杂度

**观点 B**：L2 = 多维索引
- 维度 1: 时间线（按周/月聚合）
- 维度 2: 项目（按 project_id 聚合）
- 维度 3: 类型（按 type 聚合）

**待定**：需要进一步讨论

---

## 六、技术实现困难

| 困难 | 难度 | 原因 |
|------|------|------|
| 场景边界检测 | ⭐⭐⭐⭐⭐ | 没有标准答案，依赖 LLM 判断可能不稳定 |
| LLM 索引质量 | ⭐⭐⭐⭐ | 关键词遗漏、漂移、成本 |
| 与 tdai 兼容 | ⭐⭐⭐ | 数据迁移、双系统并存 |
| 三层检索交互设计 | ⭐⭐⭐ | 用户如何"选择"展开哪一层？ |

---

## 七、下一步行动

1. **修复 memory-tdai 的 VectorStore 问题**（当前阻塞）
2. 做 MVP 验证核心假设：
   - QA 生成（规则提取）
   - L1 聚合（Phase 1：纯时间窗口）
   - 三层检索
3. 验证目标：
   - 用户能否通过 L1 概览找到正确场景？
   - Token 节省是否达到预期？

---

## 八、待解决问题

1. QA 的 type 字段是否影响 L1 聚合？
2. L2 层的最终定位？
3. 如何处理"迭代过程"的价值？（只保留最新结论 vs 保留迭代链）

---

*本文档将持续更新，记录 memory-qa 架构设计的讨论进展。*
