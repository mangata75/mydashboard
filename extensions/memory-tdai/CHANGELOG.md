# Changelog

本文件记录 `@tdai/memory-tdai` 插件的所有显著变更，格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [Semantic Versioning](https://semver.org/)。

---

## [0.1.3] — 2026-06-08

### 修复

1. **HEARTBEAT/cron QA 污染 recall 上下文注入** — 在 `getLatestQA()` SQL 以及 `auto-recall.ts` 的固定注入、fallback search、hybrid search 三处增加内容级过滤（HEARTBEAT、System:、健康检查、性格分析、新闻简报），防止自动化内容进入 `<recent-conversation>` 注入和 QA 向量召回结果
3. **vec0 向量表距离指标修复** — l1_vec 和 qa_vec 创建时未指定 `distance_metric=cosine`，导致余弦距离系统性偏移（hermes 搜索距离 1.12）。从备份旧 vec0 内部表提取 338+2856 个向量 → 重建新表（带 cosine）→ 文件替换（不停服）。修复后距离正常（hermes 搜索 0.6260），optimizer 恢复检索。脚本：`fix-vec-metric.cjs`

---

## [0.1.2] — 2026-03-26

### 更新内容

1. 优化对话捕获与记忆抽取过滤机制

## [0.1.1] — 2026-03-25

### 更新内容

1. 兼容 openclaw 2026.3.23 更新

## [0.1.0] — 2026-03-25

> 首个正式发布版本。本地优先的四层记忆系统（L0→L1→L2→L3），基于 SQLite + LLM 实现对话捕获、记忆提取、场景归纳与用户画像。

### 更新内容

1. 关键字检索增加 FTS5 全文索引，采用 jieba 分词
2. 未配置远程 embedding 服务时，默认不开启 embedding 能力（不自动使用本地 embedding，且封禁主动使用本地 embedding 的配置入口）
3. 优化 L2、L3 生成 prompt 以控制生成内容大小（减少 token 开销）
4. Pipeline 调度器优化文件锁用法
5. 避免全量读取 L0、L1 数据

---

## [0.1.4] — 2026-08-27

### 修复

1. **clean-workspace persona.md 悬空引用（历史 ISSUE-584240f2）根治** — `CleanContextRunner` 以空隔离目录作为默认 workspaceDir 时，AI 持有 read 工具会习惯性读取 `{工作区}/persona.md` → 每次执行产生 `read failed: ENOENT`（5月底至今反复）。修复：
   - `getCleanWorkspaceDir()` 幂等预置说明占位 persona.md（`flag: "wx"` 已存在即跳过）——文件存在 → AI 读取成功不再报错；内容仅一句隔离说明 → 即使被 bootstrap 注入也不污染 clean context
   - `run()` 前置 `CLEAN_GUARD` 防读指令——兜底防止 AI 读取任意不存在的工作区文件（persona.md/AGENTS.md 等）
   - 触发场景：`l1-extractor`（不传 workspaceDir）启动 embedded agent 时；触发节点：每次 L1 提取任务执行
