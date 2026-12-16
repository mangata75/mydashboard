# HSC Knowledge Base Schema

## 核心原则

1. **raw/不可变**：永远不修改raw/中的文件
2. **wiki/由LLM维护**：人类只读，LLM负责写入和更新
3. **编译而非检索**：查询时读取wiki/，不直接读raw/
4. **知识复利**：每次ingest级联更新相关页面
5. **[[wikilinks]]关联**：所有引用使用双向链接

---

## 目录结构

```
raw/                    — 不可变源文档
wiki/                   — LLM编译维护
wiki/index.md           — 主目录（每次操作更新）
wiki/log.md             — 操作日志（追加式）
wiki/stats.md           — 统计报告（自动更新）
wiki/_maintenance/      — 维护报告
CLAUDE.md               — 本Schema文件
```

---

## 知识类型定义

### 类型1: requirements（需求文档）

**用途**：需求分析 → 代码块生成

**目录**：`wiki/requirements/`

**多项目结构**：
```
wiki/requirements/
├── index.md              # 总索引（所有项目汇总）
├── _default/             # 默认项目（通用需求）
│   ├── index.md          # 项目索引
│   ├── active/           # 进行中
│   ├── completed/        # 已完成
│   └── archived/         # 已归档
├── project-a/            # 项目A
│   ├── index.md
│   ├── active/
│   ├── completed/
│   └── archived/
└── project-b/            # 项目B
    ├── index.md
    ├── active/
    ├── completed/
    └── archived/
```

**Frontmatter**：
```yaml
---
title: 需求标题
type: requirement
project: 项目名称（对应目录名）
priority: high | medium | low
status: draft | in_progress | completed | cancelled
sources:
- raw/requirements/<project>/xxx.md
related:
- "[[另一个需求]]"
created: YYYY-MM-DD
updated: YYYY-MM-DD
completed_at: YYYY-MM-DD  # 完成时自动添加
---
```

**页面模板**：
```markdown
## 需求概述
[需求描述]

## 验收标准
- [ ] 标准1
- [ ] 标准2

## 代码块模板
```python
# 代码示例
```

## 技术要点
- 要点1
- 要点2

## 相关知识
- [[相关技术]]
- [[测试用例]]
```

**自动维护**：
- 检测到`status: completed`，30天后自动移动到该项目的`archived/`
- 定期检查是否有相关的测试用例，没有则提示创建
- 更新项目索引和总索引

**添加新项目**：
```bash
# 创建项目目录
mkdir -p raw/requirements/<project-name>
mkdir -p wiki/requirements/<project-name>/{active,completed,archived}

# 创建项目索引
touch wiki/requirements/<project-name>/index.md
```

---

### 类型2: finance（金融知识）

**用途**：量化交易参考

**目录**：`wiki/finance/`

**子目录**：
- `concepts/` - 概念
- `indicators/` - 指标
- `strategies/` - 策略
- `_deprecated/` - 过期知识

**Frontmatter**：
```yaml
---
title: 页面标题
type: concept | indicator | strategy
risk_level: low | medium | high
timeframe: intraday | swing | long-term
assets:
- 股票
- 期货
sources:
- raw/finance/xxx.md
related:
- "[[相关指标]]"
created: YYYY-MM-DD
updated: YYYY-MM-DD
valid_until: YYYY-MM-DD  # 可选：知识有效期
deprecated_by: "[[新版本页面]]"  # 可选：被替代
---
```

**页面模板**：
```markdown
## 概念解释
[概念描述]

## 公式/计算方法
- 公式1
- 公式2

## Python实现
```python
# 代码实现
```

## 应用场景
- 场景1
- 场景2

## 相关知识
- [[相关概念]]
- [[策略应用]]
```

**自动维护**：
- 指标相关性强时，自动创建对比页面
- 策略与指标自动关联
- 过期策略自动标记deprecated

---

### 类型3: testing（测试用例）

**用途**：自动化用例维护

**目录**：`wiki/testing/`

**子目录**：
- `cases/` - 测试用例
- `automation/` - 自动化脚本
- `templates/` - 测试模板

**Frontmatter**：
```yaml
---
title: 测试用例标题
type: test-case | test-suite
automation: manual | semi-auto | full-auto
cli_command: /命令（如适用）
tags:
- 冒烟
- 回归
- E2E
coverage: full | partial | none
sources:
- raw/testing/xxx.md
related:
- "[[被测需求]]"
created: YYYY-MM-DD
updated: YYYY-MM-DD
last_run: YYYY-MM-DD  # 可选：最后执行时间
---
```

**页面模板**：
```markdown
## 测试目标
[测试目的]

## 前置条件
- 条件1
- 条件2

## 测试步骤
1. 步骤1
2. 步骤2

## 预期结果
- 结果1
- 结果2

## 自动化脚本
```bash
# CLI命令或脚本
```

## 维护记录
- YYYY-MM-DD: 更新内容
```

**自动维护**：
- 检测到需求完成，自动提示创建测试用例
- 自动化脚本变更时，更新相关测试用例
- CLI命令变更时，标记需要更新的测试

---

### 类型4: skills（Skill文档）

**用途**：CLI操作参考

**目录**：`wiki/skills/`

**子目录**：
- `active/` - 活跃Skill
- `deprecated/` - 废弃Skill

**Frontmatter**：
```yaml
---
title: Skill名称
type: skill
trigger: /命令
status: active | deprecated
dependencies:
- 依赖项
deprecated_reason: 原因  # 如果废弃
replacement: "[[新Skill]]"  # 如果有替代
sources:
- raw/skills/xxx.md
created: YYYY-MM-DD
updated: YYYY-MM-DD
---
```

**页面模板**：
```markdown
## 功能说明
[功能描述]

## 命令参数
| 参数 | 说明 | 示例 |
|------|------|------|
| -p | 参数说明 | 示例值 |

## 使用示例
```bash
/skill-name -p value
```

## 常见问题
- 问题1 → 解决方案
```

**自动维护**：
- Skill文件变更时，自动更新wiki
- 依赖项变更时，标记需要审核
- CLI命令变更时，自动检测兼容性

---

### 类型5: technical（技术文档）

**用途**：通用技术知识

**目录**：`wiki/technical/`

**Frontmatter**：
```yaml
---
title: 技术主题
type: concept | tutorial | reference
tech_stack:
- 技术栈
difficulty: beginner | intermediate | advanced
sources:
- raw/technical/xxx.md
related:
- "[[相关技术]]"
created: YYYY-MM-DD
updated: YYYY-MM-DD
---
```

---

### 类型6: cross-domain（跨领域知识）

**用途**：跨领域知识关联

**目录**：`wiki/cross-domain/`

**Frontmatter**：
```yaml
---
title: 跨领域知识标题
type: cross-domain
domains:
- finance
- testing
sources:
- raw/finance/xxx.md
- raw/testing/yyy.md
related:
- "[[finance/策略]]"
- "[[testing/自动化]]"
created: YYYY-MM-DD
updated: YYYY-MM-DD
---
```

**自动创建规则**：
- 当知识涉及多个领域时自动创建
- 最少涉及2个类型才创建

---

## 工作流

### 1. Ingest（编译）

**命令**：`/hscMem ingest <raw_file>`

**执行步骤**：
1. 读取raw/源文档
2. 识别知识类型
3. 应用对应模板，创建wiki页面
4. 级联更新：
   - 对应类型的index.md
   - 相关页面（通过关键词检测）
   - wiki/index.md
   - wiki/log.md
   - wiki/stats.md
5. 检测是否需要创建跨领域关联
6. Git提交

**级联更新示例**：
```
ingest raw/finance/macd-tutorial.md
  ↓
创建 wiki/finance/indicators/macd.md
  ↓
更新 wiki/finance/index.md
  ↓
更新 wiki/finance/concepts/ema.md（添加[[macd]]引用）
  ↓
更新 wiki/index.md
  ↓
更新 wiki/stats.md
  ↓
追加 wiki/log.md
  ↓
Git提交
```

---

### 2. Query（查询）

**命令**：`/hscMem query <question>`

**执行步骤**：
1. LLM分析问题，识别知识类型和关键词
2. 读取wiki/index.md定位类型
3. 读取对应类型的index.md
4. 匹配候选页面
5. 读取详细页面，追踪[[wikilinks]]
6. 综合答案，附上引用

**查询流程**：
```
query "MACD指标怎么在Python中实现？"
  ↓
意图识别: type=finance, keywords=[MACD, Python]
  ↓
读取 wiki/index.md
  ↓
定位到 wiki/finance/index.md
  ↓
匹配候选: wiki/finance/indicators/macd.md
  ↓
读取页面 + 追踪[[wikilinks]]
  ↓
综合答案 + 引用
```

---

### 3. Lint（健康检查）

**命令**：`/hscMem lint`

**检查项**：
| 检查项 | 说明 | 严重级别 |
|--------|------|----------|
| 矛盾检测 | 不同页面的冲突声明 | 高 |
| 断链检测 | [[wikilinks]]指向不存在的页面 | 中 |
| 孤立页面 | 无incoming links的页面 | 低 |
| 缺失概念 | 被引用但未创建的页面 | 中 |
| 过期知识 | 超过90天未更新的知识 | 低 |

**输出**：`wiki/_maintenance/lint-reports/YYYY-MM-DD.md`

---

### 4. Update（更新）

**命令**：`/hscMem update <wiki_file>`

**触发场景**：
- 手动触发
- raw/源文档更新
- 相关页面更新

**执行步骤**：
1. 检查是否有新的raw/版本
2. 对比差异
3. 更新wiki页面
4. 级联更新相关页面
5. 追加log.md
6. Git提交

---

### 5. Archive（归档）

**命令**：`/hscMem archive <wiki_file>`

**执行步骤**：
1. 移动到对应类型的archived/目录
2. 更新frontmatter: status=archived
3. 移动raw/到raw/_archive/
4. 更新index.md
5. 追加log.md
6. Git提交

**自动归档规则**：
- requirements: status=completed后30天自动归档
- 所有类型: 超过180天未更新提示归档

---

### 6. Sync（同步）

**命令**：`/hscMem sync`

**执行步骤**：
1. git pull
2. 检查冲突
3. git push
4. 更新log.md

---

## 知识生命周期

```
新增 → 活跃 → 更新 → 过期/归档 → 删除/恢复
```

**状态定义**：
| 状态 | 目录位置 | 说明 |
|------|----------|------|
| active | wiki/xxx/ | 正常使用中 |
| deprecated | wiki/xxx/_deprecated/ | 过期，仍可查询 |
| archived | wiki/xxx/archived/ | 归档，不参与常规检索 |
| deleted | 仅git历史 | 彻底删除 |

---

## 命名约定

| 规则 | 示例 |
|------|------|
| 文件名 | kebab-case（如macd-indicator.md） |
| 内部链接 | [[页面名]] |
| 源引用 | raw/finance/xxx.md |

---

## log.md格式

```markdown
## YYYY-MM-DD HH:MM
- **操作**: ingest | query | update | archive | lint
- **源文档**: raw/xxx.md（如适用）
- **创建页面**: wiki/xxx.md（如适用）
- **更新页面**: 
  - wiki/xxx.md
  - wiki/index.md
- **发现**: 可选的发现或建议
```

---

## 自动维护配置

```yaml
auto_maintenance:
  stale_after_days: 90      # 90天未更新标记为stale
  archive_after_days: 180   # 180天未更新自动归档
  lint_frequency: weekly    # 每周执行lint
  cascade_update: true      # 启用级联更新
  cascade_depth: 2          # 级联更新深度
```

---

## 快速启动

```bash
# 添加第一个文档
vim hsc-kb/raw/finance/macd-tutorial.md

# 编译
> /hscMem ingest raw/finance/macd-tutorial.md

# 查询
> /hscMem query "MACD怎么用Python实现？"

# 健康检查
> /hscMem lint
```
