# 🔥 GitHub Trending 推荐引擎逻辑说明

> 文档版本：2026-10-14 ｜ 对应脚本：`scripts/github-trending-format.py`、`scripts/news/github-trend-candidates.py`、`scripts/news/github-trending.sh`

---

## 1. 总体架构

```
GitHub API 3查询
   │  (30天创建 + 7天活跃 + stars>200 + sort=stars + per_page=20)
   ▼
合并去重 (merge_items by id) ──► 候选池 50~51 个
   │
   ├──► 过滤 EXCLUDE（16 类排除项）
   │         │
   │         ▼
   │   ai_score 打分（AI关键词 + 插件权重 + 星标加分）
   │         │
   │         ▼
   │   降序排序，取 Top5 ──► format.py 格式化 ──► 钉钉推送（主消息）
   │
   └──► 剩余候选按 20 类用途分类 ──► 全览 md + Pillow 柱状图 ──► 钉钉发送（附件）

全程穿插：LLM 4件套（deepseek-v4-flash 并发5路）增强"延伸分析"字段
```

---

## 2. 数据获取层（github-trending.sh）

| 参数 | 值 | 说明 |
|------|-----|------|
| 查询数 | 3 次独立查询 | 拆分关键词避免 GitHub API 关键词数量限制 |
| 查询条件 | `created:>30天前 + pushed:>7天前 + stars:>200` | 滚动窗口 |
| 排序 | `sort=stars&order=desc` | 按星标降序 |
| 单页大小 | `per_page=20` | 3 查询理论最大 60 条 |
| 合并去重 | 按 repo `id` 去重 | 去重后实际 50~51 条 |
| 健壮性 | 连接10s/总30s 超时 + 3次指数退避重试 + HTTP 状态码检测 | 10-13 加固版 |

3 组关键词：
1. `ai OR llm OR agent OR gpt OR model OR mcp`
2. `plugin OR extension OR vscode OR cursor OR copilot OR browser`
3. `tool OR cli OR dashboard OR framework OR sdk OR automation`

---

## 3. 过滤层（EXCLUDE 排除项）

命中 **repo 名 或 description** 即排除，共 16 类：

```
freecodecamp / awesome- / awesome / public-apis / build-your-own-x
system-design-primer / coding-interview / developer-roadmap / every-programmer
cs-notes / javaguide / interview / project-based-learning
free-programming-books / openclaw
```

> 目的：剔除"学习资源合集/榜单类"，聚焦**可落地的工具与项目**。

---

## 4. 打分层：ai_score（核心推荐逻辑）

```python
def ai_score(item):
    name = item['full_name'].lower()
    desc = (item.get('description') or '').lower()
    topics = ' '.join(item.get('topics', []) or []).lower()
    text = f"{name} {desc} {topics}"
    score = 0
    # AI 关键词（32 个）：命中 name +3 分，命中 desc/topics +1 分
    for kw in AI_KEYWORDS:
        if kw in text:
            score += 3 if kw in name else 1
    # 插件/工具关键词（20 个，权重翻倍）：命中 name +6 分，命中 desc/topics +2 分
    for kw in PLUGIN_KEYWORDS:
        if kw in text:
            score += 6 if kw in name else 2
    # 星标加分：每 1000 star 加 1 分，封顶 8 分（8k+ 不再加分）
    score += min(item.get('stargazers_count', 0) // 1000, 8)
    return score
```

### 4.1 AI 关键词表（32 个，+3/+1）
`ai llm agent gpt model machine learning neural large language diffusion embedding rag mcp copilot claude openai anthropic mistral transformer fine-tune inference prompt vector stable diffusion midjourney ollama lmstudio vllm langchain llamaindex autogen crewai dify`

### 4.2 插件/工具关键词表（20 个，+6/+2）
`plugin extension addon vscode cursor copilot ide chrome browser tool cli app client ui gui dashboard panel assistant chatbot bot`

### 4.3 计分规则小结

| 信号 | 权重 | 封顶 |
|------|------|------|
| AI 关键词命中 repo 名 | +3/个 | 无 |
| AI 关键词命中描述/topics | +1/个 | 无 |
| 插件/工具关键词命中 repo 名 | +6/个 | 无 |
| 插件/工具关键词命中描述/topics | +2/个 | 无 |
| 星标 | +1/1000 | **8 分**（8k+ 封顶） |

---

## 5. 排序与 Top5 选取

```
filtered.sort(key=ai_score, reverse=True)   # 按 ai_score 降序
top = filtered[:5]                           # 取前 5 → 当日推送
```

- Top5 进入 `format.py` 老模板格式化（简介/Stars/使用场景/延伸分析 4件套）→ 主推送
- 其余候选 → 按 20 类用途分类 → 生成全览 md + 柱状图 → 附件发送

### 5.1 候选池 20 类用途分类（PURPOSE_TERMS）

```
🛠️ LLM 应用开发平台        🧠 本地大模型推理/运行工具   📄 文档/格式转换工具
📊 监控/可观测/告警平台     🤖 AI Agent 编排/工作流自动化 📚 RAG 知识库/向量检索
🎨 内容生成（文/图/音/视频）🧩 开发框架/工具库            🔌 编辑器/IDE 插件或扩展
🌐 浏览器扩展              🖥️ 可视化界面/Web 应用       🗄️ 数据/向量存储与检索
☁️ 后端服务/API/部署       💻 命令行工具               🧪 测试/质量保障工具
💬 自然语言处理/翻译       📰 信息聚合/抓取/新闻        🎮 游戏/交互
🔐 安全/认证/隐私          ⚙️ DevOps/容器/云           📖 学习/资源类
🤖 AI/大模型相关项目（兜底） 📦 其他（兜底）
```

---

## 6. LLM 4件套增强（2026-10-13 新增）

| 项 | 值 |
|----|-----|
| 模型 | deepseek-v4-flash（直调，无网关） |
| 并发 | 5 路 |
| 超时 | 20s/个（自 15s 上调，防头部大项目超时） |
| 生成字段 | 技术价值 / 适用人群 / 学习建议 / 商业潜力 |
| 成功率 | 46/51（10-14 实证） |
| 回退 | 单项目失败 → 规则 4件套兜底；整体失败 → 全量规则，不阻断推送 |

> 规则 4件套 = 关键词用途推断 + 官方 description 提炼，保证"无 LLM 也有内容"。

---

## 7. ⚠️ 已知缺陷（2026-10-14 实证）与修复方案

### 7.1 缺陷现象
10-13 与 10-14 连续两日 **Top5 名单与顺序完全一致**，推送观感"内容相同"。

### 7.2 根因分析（实证排除法）
- ✅ 数据是新鲜的：候选池 50→51 项，star 全部更新（dsh 12,713→14,698，一夜+1985）
- ❌ 不是缓存/脚本 bug：3 查询全 HTTP 200，LLM 46/51，日志正常
- 🎯 真凶：**30 天滚动创建窗口 + stars 排序** → 头部 repo 创建 5~25 天内、star 数千级，窗口每天只挪 1 天 → Top5 被同一批 repo 锁死
- 💡 佐证：昨日候选池中 `yetone/magpie`(10.8k)、`zai-org/ZCode`(7.7k)、`AIHOT`(7.4k) 高星未上榜——`ai_score` 的插件权重 + 星标封顶 8 分，把同一批 repo 永远顶在榜首

### 7.3 修复方案①（推荐 · 机制层根治）：已推送去重账本
- 新增状态文件 `.github-trend-pushed.json`：记录近 3 天已推送 Top5 的 repo 名单
- `format.py` 加 `--skip` 参数：选 Top5 时跳过近 3 天已推送 repo，从高分池子补位（magpie/ZCode/AIHOT 立刻补上）
- 推送成功后把今日 Top5 写入账本，滚动保留 3 天，超期自动可复推
- **回退**：删除账本文件即恢复原逻辑
- **预期收益**：每日必有新面孔，质量不降（高分池子够大）

> 备选：方案② 缩短窗口（created:>7天，换血激进但漏头部大热）；方案③ 重叠≥3 才补位（最稳但逻辑稍复杂）

---

## 8. 关键文件清单

| 文件 | 职责 |
|------|------|
| `scripts/news/github-trending.sh` | 总调度：fetch → 合并 → LLM → format → 推送 |
| `scripts/github-trending-format.py` | 过滤 + ai_score 打分 + Top5 排序 + 老模板格式化 |
| `scripts/news/github-trend-candidates.py` | 候选池全览 md + 分类柱状图 |
| `scripts/news/github-llm-analysis.py` | LLM 4件套（deepseek-v4-flash 并发直调） |
| `scripts/news/.github-token` | GITHUB_TOKEN（限流 10→30 次/分） |

---

> 生成时间：2026-10-14 ｜ 依据脚本源码 + 运行日志实证，非推测
