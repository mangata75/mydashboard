# 📦 GitHub Trend 任务优化 — 模板资产全景检索报告

> **生成时间**: 2026-10-13 09:53（09:59 更新：补「老模板」专章 + 演进时间线）
> **检索目的**: 为「优化 GitHub Trending 任务」提供全量模板素材
> **检索范围**: `/root/.openclaw/workspace` 全量扫描（scripts / skills / cron / docs）+ git 历史 + cron 运行记录
> **检索方式**: 关键词全量扫描（template/模板/trend/github/news）+ 目录遍历 + git log + runs jsonl 双路兜底

---

## 〇、⭐ 老模板（历史版本 · 7/29 回退目标）— 重点

> 你说的「比较老的模板」已定位：**2026-03-29 ~ 07-29 期间 OpenClaw cron（LLM 驱动）的 GitHub Trending 推送格式**。
> 7/29 你明确要求回退到该模板（记忆记录确认），完整样例保留在 `/root/.openclaw/cron/runs/b2bf5da7-8903-4863-874c-bea721a53ea1.jsonl`（94 条运行记录）。

### 0.1 老模板格式（完整样例 · 2026-03-29）

```markdown
## 🔥 GitHub 热门项目 (2026年3月29日)

### 1. [obra/superpowers](https://github.com/obra/superpowers)
- 简介：一个 agentic 技能框架与软件开发方法论
- ⭐ Stars：121,214
- 使用场景：
  - 构建 AI Agent 自动化工作流
  - 提升开发团队的编码效率
  - 实现复杂任务的多步骤编排
- 延伸分析：
  - **技术价值**：这是一个重新定义软件开发方式的框架，融合了 AI Agent 能力和传统开发方法论...
  - **适用人群**：全栈开发者、AI 工程师、技术团队负责人
  - **学习建议**：先阅读 README 中的方法论部分，理解其核心理念后再实践
  - **商业潜力**：可作为企业 AI 转型的基础设施，帮助团队快速构建 AI 驱动的开发流程

---

### 2. [twentyhq/twenty](https://github.com/twentyhq/twenty)
...
```

### 0.2 老模板特征

| 维度 | 特征 |
|------|------|
| **标题** | `## 🔥 GitHub 热门项目 (YYYY年M月D日)`（emoji + 中文日期） |
| **条目** | `### N. [owner/repo](链接)`（Markdown 三级标题） |
| **字段** | 简介 / ⭐ Stars / 使用场景（列表）/ 延伸分析（列表） |
| **延伸分析** | 固定 4 件套：**技术价值 / 适用人群 / 学习建议 / 商业潜力** |
| **筛选策略** | GitHub API 取 30 个 → 排除巨型项目（freeCodeCamp/awesome/public-apis/build-your-own-x 等）→ 精选 3-5 个 |
| **生成方式** | **LLM 智能生成**（tc-code-latest 模型，OpenClaw cron agentTurn） |

### 0.3 演进时间线（老模板 → 当前）

| 时间 | 事件 | 版本 |
|------|------|------|
| 03-29 ~ 07-29 | OpenClaw cron 每日 14:00 推送（b2bf5da7 job，94 条记录） | **老模板**（LLM 驱动） |
| **07-29** | ⚡ **你手动触发后发现机制问题 → 要求回退到旧 OpenClaw cron 逻辑**（样式全保留，仅触发机制改 crontab+task-runner.sh） | 回退老模板 |
| 07-30 | 你反馈「模板又乱了」→ 修复排除关键词大小写匹配 → 搜索策略改「近 30 天创建 + 活跃」 | 老模板+搜索修复 |
| 08-03 | `007deed` 聚焦 AI 方向（脚本化 format.py 第一版，标题 `## 🤖 GitHub AI 热门项目`） | 脚本版 v1 |
| 08-03 | `1e220af` 聚焦 AI 插件与工具（插件权重翻倍 + project_type 分类 + 标题 `## 🔌 GitHub AI 插件 & 工具热门`） | 脚本版 v2 |
| 08-24 | `89f5c7a` 脚本层分类规范化（分目录 scripts/news/ + 软链接） | 脚本版 v3 |
| 09-04 | 「用途述说」优化（用途优先+官方描述，19 类用途词表；备份 .bak-20260904） | 脚本版 v4 |
| 09-15 | crontab 改造：3 次拆分查询（每次 ≤6 关键词）+ send-ddingtalk-text.sh（4 次重试+抖动） | 脚本版 v5（当前） |

### 0.4 老模板 vs 当前脚本版对比

| 维度 | 老模板（LLM 版） | 当前脚本版（9/4 后） |
|------|------------------|----------------------|
| 标题 | `## 🔥 GitHub 热门项目 (2026年3月29日)` | `## 🔌 GitHub AI 插件 & 工具热门 (2026-10-13)` |
| 条目 | `### 1. [owner/repo](url)` | `### 1. [owner/repo](url) 🔌 AI 插件/工具` |
| 字段 | 简介/⭐ Stars/使用场景/延伸分析 | 简介/亮点/⭐ Stars/语言/标签/使用场景/延伸分析 |
| 延伸分析 | 固定 4 件套（技术价值/适用人群/学习建议/商业潜力） | 单段分析（用途优先+官方描述） |
| 生成方式 | LLM 智能生成 | 脚本硬编码规则（analyze_project） |
| 搜索策略 | stars 排序取 30 → 人工筛选 | 3 组关键词 + 30 天内创建 + 7 天内活跃 + AI 打分 |
| 项目范围 | 全领域 | 仅 AI/插件/工具方向 |

### 0.5 优化建议（基于老模板）

1. **若以老模板为基准**：当前脚本版已偏离老格式（多了亮点/语言/标签字段、延伸分析从 4 件套变单段、标题从"🔥 热门项目"变"🔌 AI 插件&工具"）——若要回退样式，核心改动在 `format.py` 的 `output +=` 拼接段
2. **老模板的 4 件套延伸分析更有价值**：技术价值/适用人群/学习建议/商业潜力 是结构化价值判断，当前脚本版 9/4 后虽改为用途优先，但未恢复 4 件套结构
3. **LLM 生成 vs 脚本规则**：老模板由 LLM 生成（质量高但依赖 AI 在线、有排队延迟问题——这是 7/29 回退触发机制的原因）；当前脚本版无 AI 依赖但规则硬编码。优化时可选：脚本抓数据 + LLM 生成分析（折中）

---

## 一、GitHub Trend 任务现状画像（优化起点）

### 1.1 当前运行形态

| 维度 | 现状 |
|------|------|
| **调度方式** | crontab 独立脚本（`3 14 * * *`，错开整点避钉钉 QPS 限流） |
| **主脚本** | `scripts/github-trending.sh`（软链 → `scripts/news/github-trending.sh`） |
| **格式化** | `scripts/news/github-trending-format.py` |
| **发送** | `scripts/send-ddingtalk-text.sh`（纯文本，带 4 次重试+抖动） |
| **输出形式** | 钉钉纯文本（Markdown 渲染） |
| **数据源** | GitHub Search API（3 次查询 × 6 关键词，30 天内创建 + 7 天内活跃 + stars>200） |
| **内容定位** | 聚焦「AI 插件 & 工具」方向，取前 5，中文介绍 |

### 1.2 运行链路

```
crontab 14:03
  └─ github-trending.sh
       ├─ 3× GitHub Search API（关键词拆分查询）
       ├─ 合并去重（按 repo id）
       ├─ github-trending-format.py（AI 相关度打分 → 取前5 → 中文生成）
       └─ send-ddingtalk-text.sh（钉钉推送，失败降级通知）
```

### 1.3 已知痛点（优化切入点）

| # | 痛点 | 现状 |
|---|------|------|
| 1 | **项目分析规则硬编码** | format.py 里 `analyze_project()` 用 `if 'grok' in name` 等写死多个项目规则，新项目无法覆盖，通用分支易"套话" |
| 2 | **无重试/无幂等** | 相比 news-briefing-retry.sh 的判重+退避+轮询，GitHub Trend 失败仅发降级通知，无自动重试 |
| 3 | **查询关键词硬编码** | 3 组关键词写死在脚本数组里，不可配置、不可动态调整 |
| 4 | **无历史归档** | 推送内容不落盘，无法回溯历史趋势 |
| 5 | **输出格式固定** | 纯文本无富文本/图片，无同类任务（新闻简报）的深度分析结构 |

---

## 二、模板资产全景清单（按相关度分级）

### 🥇 特级：历史老模板（7/29 回退目标）

| # | 模板 | 位置 | 说明 |
|---|------|------|------|
| S1 | **老模板推送格式**（LLM 版） | cron 运行记录 `b2bf5da7...jsonl`（94 条，03-29~07-29） | ⭐ 完整样例见第〇章：`## 🔥 GitHub 热门项目` + `### N. [owner/repo]` + 简介/⭐Stars/使用场景/延伸分析（4 件套） |
| S2 | **老任务提示词** | 同 job 运行记录（agentTurn 逻辑，tc-code-latest 模型驱动） | LLM 版任务模板：GitHub API 取 30 → 排除巨型 → 精选 3-5 → 中文生成 |

### 🟢 A 级：GitHub Trend 任务直接相关（当前资产）

| # | 模板 | 路径 | 类型 | 与优化结合点 |
|---|------|------|------|--------------|
| A1 | **主执行脚本模板** | `scripts/github-trending.sh` → `scripts/news/github-trending.sh` | shell 任务脚本 | 优化主体；含 3 查询+合并+调用+发送全链路 |
| A2 | **输出格式化模板** | `scripts/news/github-trending-format.py` | Python 格式化 | ⚠️ 硬编码分析规则所在地；含 AI 打分/排除清单/类型判定 |
| A3 | **钉钉文本发送模板** | `scripts/send-ddingtalk-text.sh` | shell 发送脚本 | 含 4 次重试+1-3s 抖动+processQueryKey 判成功，可直接复用 |
| A4 | **cron 调度条目** | `crontab -l`（`3 14 * * *`） | 调度配置 | 优化调度时机/频次的基准 |
| A5 | **历史版本备份** | `scripts/github-trending-format.py.bak-20260904`、`scripts/news/github-trending.sh.bak-20260904` | 回滚基线 | 9/4「用途述说」优化前基线，可对照回滚 |

### 🔵 B 级：同类任务/脚本模板（可复用模式）

| # | 模板 | 路径 | 类型 | 与优化结合点 |
|---|------|------|------|--------------|
| B1 | **失败兜底重试模板** | `scripts/news/news-briefing-retry.sh` | shell 脚本 | ⭐ 判重（读 cron runs finished）+按天幂等计数+POLL 轮询+递增退避+失败报告。GitHub Trend 可直接借鉴做自动重试 |
| B2 | **钉钉文件发送模板** | `scripts/send-file-to-ddingtalk.sh`（skill: `dingtalk-file-send`） | shell 发送脚本 | 若趋势改为发 md/Excel 文件版，用此通道（铁律：只能用脚本方式） |
| B3 | **systemd 定时任务模板** | `scripts/core/openclaw-task.service` + `openclaw-task.timer` | systemd 单元 | 若从 crontab 迁回 systemd/网关托管的备选方案 |
| B4 | **健康检查任务模板** | `scripts/daily-health-check.sh` | shell 任务脚本 | 同构任务（多模块+报告+发送），可作为任务骨架参考 |
| B5 | **OpenClaw 网关级 cron 任务模板** | `/root/.openclaw/cron/jobs.json`（新闻简报/性格分析/健康检查 3 个 job） | JSON 任务配置 | ⭐ 含 **agentTurn 提示词模板**+delivery+failureAlert 完整结构；若趋势改为「LLM 智能生成中文介绍」，可整体迁移到网关 cron |

### 🟡 C 级：Skill 输出/提示词模板（内容生成参考）

| # | 模板 | 路径 | 类型 | 与优化结合点 |
|---|------|------|------|--------------|
| C1 | **新闻聚合输出模板** | `skills/news-aggregator/SKILL.md` | skill 输出规范 | ⭐ 输出结构：新闻要点+趋势分析+💡从业者建议。可移植为 GitHub Trend 的「趋势分析+开发者建议」板块 |
| C2 | **每日任务输出模板** | `skills/daily-tasks/SKILL.md` | skill 输出规范 | 新闻简报深度分析模板（板块+趋势+建议+总结表），已沉淀为高深度模板 |
| C3 | **GitHub CLI 用法模板** | `skills/github/SKILL.md` | skill 文档 | gh CLI 查询方式参考（可选替代 Search API 或补充数据源） |
| C4 | **新闻任务提示词模板** | `jobs.json` → 新闻简报 job `payload.message` | 提示词模板 | ⭐ 含 9/4 加固的「正式文本输出硬要求」教训条款，LLM 方案必抄 |

### 🟠 D 级：文档/流程模板（工程化治理参考）

| # | 模板 | 路径 | 类型 | 与优化结合点 |
|---|------|------|------|--------------|
| D1 | **开发文档模板集** | `skills/agent-dev-harness/templates/`（DECISION / DESIGN / REQUIREMENTS / TASKS / TEST-REPORT / ROLLBACK-LOG / HARNESS-STATE） | 流程文档 | 优化方案可用这些模板产出决策/设计/测试文档 |
| D2 | **skill 创建规范** | `skills/skill-creator-canonical/references/`（authoring-guide / output-patterns / progressive-disclosure / weak-model-fallbacks / workflows） | skill 规范 | 若把 GitHub Trend 沉淀为 skill，按此规范写 |
| D3 | **agent-dev-harness 规则参考** | `skills/agent-dev-harness/references/`（decision-format / gate-checks / skill-spec / plugin-spec / error-messages） | 规则参考 | 工程化约束参考 |

### 🟣 E 级：业务报告/输出模板（间接参考）

| # | 模板 | 路径 | 类型 | 结合点 |
|---|------|------|------|--------|
| E1 | **知识库健康报告模板** | `skills/prd-wiki/references/health-report-template.md` | 报告模板 | 结构化报告排版范式（评分表+分维度明细） |
| E2 | **PRD 页面模板** | `skills/prd-wiki/references/page-templates.md` | 文档模板 | 内容组织范式 |
| E3 | **用例分析模板** | `skills/auto-testcase-generator/references/analysis_template.md` + `excel_format.md` | 分析/交付模板 | Excel 交付格式范式 |
| E4 | **COS 配置模板** | `skills/tencent-cos-skill/references/config_template.json` | JSON 模板 | 配置外置范式（若把关键词表/规则外置为 JSON） |
| E5 | **UI/UX 审计模板** | `skills/@clawhub_tommygeoco/ui-audit/references/`、`skills/@clawhub_itsjustdri/ui-ux-design/references/` | 设计规范 | 若未来出 dashboard 看板 |

### ⚪ F 级：系统元模板（治理基线）

| # | 模板 | 路径 | 说明 |
|---|------|------|------|
| F1 | 工作日志模板 | `workspace/WORKLOG.md` | 跨天续接单一事实源 |
| F2 | 会话状态模板 | `workspace/SESSION-STATE.md` | 任务状态机 |
| F3 | 系统人格/身份模板 | `workspace/SOUL.md` / `IDENTITY.md` / `USER.md` / `AGENTS.md` / `TOOLS.md` / `MEMORY.md` | 系统级约束 |

---

## 三、与 GitHub Trend 优化的结合点分析（初步建议）

> 以下为检索后基于现有资产的结合点推演，**具体方案待你拍板后再实施**。

### 结合点 1：内容生成层 —— 硬编码规则 → 可配置/LLM 智能生成
- **现状问题**：`format.py` 的 `analyze_project()` 硬编码项目规则，新项目无法覆盖、通用分支套话
- **可选方向**：
  - **方案 A（轻量，保持脚本形态）**：把 `analyze_project` 的规则外部化为 JSON（参考 E4 COS config_template 的配置外置范式），19 类用途词表 + 项目特判规则可动态维护，不再改代码
  - **方案 B（重量，迁网关 cron）**：复用 B5 的 agentTurn 形态 + C4 提示词模板（含 9/4 正式文本输出硬要求教训），由 LLM 生成中文介绍，参考 C1/C2 输出结构加入「趋势分析+开发者建议」

### 结合点 2：可靠性层 —— 无重试 → 判重+退避+兜底
- **现状问题**：失败仅发降级通知，无自动重试、无幂等
- **可复用**：B1 `news-briefing-retry.sh` 的完整模式（判重读 runs / 按天幂等 / POLL 轮询 / 递增退避 / 失败报告），为 GitHub Trend 建同款兜底
- **发送层**：A3 `send-ddingtalk-text.sh` 已含 4 次重试+抖动，无需重复造轮子

### 结合点 3：查询层 —— 关键词硬编码 → 参数化
- **现状问题**：3 组查询关键词写死
- **可选方向**：关键词表外置为可配置 JSON（E4 范式），或改为从用户兴趣/历史偏好动态生成

### 结合点 4：交付层 —— 纯文本 → 富文本/文件版
- **现状**：A3 纯文本推送
- **可选**：若需要更丰富的排版，参考 B2 文件发送通道发 md/Excel 版；但纯文本已满足日常，此项优先级低

### 结合点 5：治理层 —— 优化过程文档化
- 优化方案产出用 D1 模板集（DECISION.md 记录方案选型、TEST-REPORT.md 记录验证），符合你的「决策悬置+验证闭环」惯例

---

## 四、关键模板内容摘录（速查）

### 4.1 查询关键词模板（A1 脚本内）
```bash
QUERIES=(
    "ai+OR+llm+OR+agent+OR+gpt+OR+model+OR+mcp"
    "plugin+OR+extension+OR+vscode+OR+cursor+OR+copilot+OR+browser"
    "tool+OR+cli+OR+dashboard+OR+framework+OR+sdk+OR+automation"
)
```

### 4.2 AI 相关度打分逻辑（A2 脚本内）
```python
ai_keywords = ['ai','llm','agent','gpt','model','mcp','copilot','claude',...]
plugin_keywords = ['plugin','extension','vscode','cursor','tool','cli','dashboard',...]
score = 基础分(name=3/desc=1) + 插件权重(name=6/desc=2) + 星标加分(min(stars//1000,8))
```

### 4.3 钉钉发送模板（A3 核心）
```bash
# 每次重试前随机抖动 1-3 秒，避开整点 QPS 限流
# 用 processQueryKey 判成功，4 次重试
SEND_RESULT=$(curl -s -X POST "https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend" ...)
PROCESS_QUERY_KEY=$(echo "$SEND_RESULT" | jq -r '.processQueryKey // empty')
```

### 4.4 失败兜底重试模式（B1 核心，可迁移）
```
触发: cron 09:05/09:10/09:20 三次
判重: 读 cron/runs/<jobId>.jsonl 最后一条 finished 记录, 今天成功即跳过
幂等: 计数文件按日期命名(State_FILE=/tmp/xxx-$(date +%F))
轮询: openclaw cron run 是异步入队, 必须 POLL 等待新 finished 记录(最多 200s)
退避: 3 次触发天然退避 5+10 分钟
```

### 4.5 新闻简报输出模板（C2 高深度版，含板块+建议）
```markdown
## 🔥 互联网科技
### 新闻要点 / 📊 趋势分析 / 💡 从业者建议
...
## 📌 总结（必学/必看/必转/必避 表格 + 一句话总结）
```

---

## 五、检索结论

- **🥇 特级·历史老模板 2 项**（S1-S2）：7/29 回退目标的 LLM 版推送格式（完整样例已在 cron 运行记录中找到），格式为 `🔥 GitHub 热门项目` + 简介/⭐Stars/使用场景/延伸分析 4 件套
- **直接相关模板 5 项**（A1-A5）：GitHub Trend 任务自身资产，含 9/4 优化基线
- **可复用模式 5 项**（B1-B5）：重试兜底 / 文件发送 / systemd 定时 / 网关 cron agentTurn 模板
- **内容生成参考 4 项**（C1-C4）：新闻聚合/每日任务输出模板 + 提示词模板
- **工程治理参考**（D/E/F 组）：文档模板、skill 规范、报告范式、系统元模板

**当前优化最值得优先借力**：
1. **🥇 老模板（S1）**：若优化目标含"恢复老模板样式"，以 `b2bf5da7` 记录为基准，对比当前 `format.py` 输出拼接段差异（标题/字段集/延伸分析 4 件套）
2. `B1 news-briefing-retry.sh`（补 GitHub Trend 重试兜底）→ **可靠性**
3. `C1/C2 输出模板` + `E4 配置外置范式`（治理内容生成与硬编码规则）→ **内容质量**
4. `D1 决策/测试模板`（优化过程文档化）→ **可回溯**

---
*数据来源: /root/.openclaw/workspace 全量只读检索（scripts/skills/cron/docs）*
