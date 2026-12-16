# L1 记忆层 v4 改动记录

## 改动时间
2026-04-20

## 核心变更

### 1. 数据库结构
- `l1_records` 新增 5 字段：topic_id, version, status, evidence_ids, superseded_reason
- 新增 `topics` 表：议题追踪

### 2. L1 提取 Prompt (v4)
- 结论导向：从"提取事实片段"改为"提取讨论结论"
- 议题追踪：讨论类内容进入议题状态机
- 证据关联：结论与 QA 对建立证据链

### 3. 新增模块
- `topic-manager.ts`：议题管理（创建/更新/归档）

### 4. 召回逻辑
- QA 固定注入 2 条（最新）
- L1 状态权重：stable=0.9, consensus=0.7, discussing=0.5
- 议题归档：超过 10 天未更新的 stable 议题自动归档

## 文件改动清单

| 文件 | 改动 |
|------|------|
| `src/prompts/l1-extraction.ts` | 重写为 v4 prompt |
| `src/record/l1-writer.ts` | 新增 v4 字段 |
| `src/record/l1-extractor.ts` | 传递 recentQAIds/candidateTopics |
| `src/record/topic-manager.ts` | 新建议题管理模块 |
| `src/store/vector-store.ts` | upsert/search/getLatestQA 支持新字段 |
| `src/hooks/auto-recall.ts` | 状态权重 + QA 固定注入 |
| `index.ts` | 集成 topic-manager |

## 配置项（可扩展）

```json
{
  "memory-tdai": {
    "extraction": {
      "enableTopicTracking": true,
      "qaFixedInject": 2
    },
    "recall": {
      "l1StatusWeights": {
        "stable": 0.9,
        "consensus": 0.7,
        "discussing": 0.5
      }
    }
  }
}
```

## 数据迁移

历史 L1 记录已迁移：
- 105 个议题已创建
- 193 条记录设为 stable
- 172 条记录关联 topic_id
