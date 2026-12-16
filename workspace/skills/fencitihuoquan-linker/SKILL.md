---
name: fencitihuoquan-linker
description: 扫描分次提货券项目需求文档，自动补充功能依赖、状态触发和数据流关联。触发场景：用户要求"补充需求关联"、"全盘扫描需求"、"建立依赖关系"、"/hscMem link"等。适用于测试用例编写前需要了解功能依赖顺序的场景。
---

# 分次提货券需求关联补充器

自动分析需求文档并补充三层关联关系：
1. **状态触发** (`state_trigger`) - 该功能触发哪个状态转换
2. **功能依赖** (`depends_on`) - 执行该功能前必须完成的功能
3. **数据流** (`provides`/`consumes`) - 输出和消费的数据字段

---

## ⚠️ 铁律：禁止筛减内容（2026-07-15 新增）

在 raw → wiki 格式转换时，必须遵守以下规则：

1. **保留原始文档全部内容**，包括字段类型、校验条件、按钮限制、异常处理、联动规则等
2. 可以重新排版、分节、改写表述，但**不能删除任何一条信息**
3. 原始文档有表格的，wiki 版本必须保留完整表格（含所有列，如字段、类型、修改权限、规则等）
4. 合并/精简内容前，必须逐条确认"这条信息确实可以省略"
5. **提交前必须逐段对比**原始文档，确认无遗漏
6. 拿不准保留还是删减的，**保留而非删除**
7. 违反此规则视为违规操作

---

## 核心文件位置

```
/root/.openclaw/workspace/hsc-kb/
├── wiki/requirements/fencitihuoquan/
│   ├── index.md                          # 项目索引
│   └── active/                           # 需求文档目录
└── raw/diagrams/
    ├── fencitihuoquan-state-flow.md      # 状态机定义
    └── fencitihuoquan-state-buttons.md   # 按钮权限矩阵
```

---

## 状态机定义（核心依据）

| 状态 | 英文 | 可执行功能 |
|------|------|------------|
| 草稿 | DRAFT | 编辑、送审、删除 |
| 待审核 | PENDING_AUDIT | 审核（通过/驳回） |
| 待发布 | PENDING_RELEASE | 编辑、发布 |
| 制卡中 | CARD_MAKING | 等待 |
| FAIL | FAIL | 重新发布 |
| 待打印 | PENDING_PRINT | 打印、灌点 |
| 已打印 | PRINTED | 打印、发布 |
| 已发布 | RELEASED | 变更合同信息、延期、终止、申请发票 |
| 已过期 | EXPIRED | 延期、终止、余额转移 |
| 已终止 | TERMINATED | 余额转移 |

---

## 执行流程

### 步骤 1: 加载状态机

读取 `raw/diagrams/fencitihuoquan-state-flow.md`，提取：
- 状态定义表
- 状态转换触发条件表
- 各状态可执行功能表

### 步骤 2: 扫描需求文档

遍历 `wiki/requirements/fencitihuoquan/active/*.md`，对每个文档：

1. 提取功能名称（从 `title` 或文件名）
2. 分析文档内容，识别：
   - 按钮/操作名称 → 映射到状态转换
   - 输入字段 → `consumes`
   - 输出字段/结果 → `provides`
   - 先决条件描述 → `depends_on`

### 步骤 3: 推断关联关系

#### 3.1 状态触发推断

根据功能名称匹配状态转换表：

| 功能关键词 | 状态转换 | state_trigger |
|------------|----------|---------------|
| 送审 | 草稿 → 待审核 | `DRAFT->PENDING_AUDIT` |
| 审核 | 待审核 → 待发布/草稿 | `PENDING_AUDIT->PENDING_RELEASE/DRAFT` |
| 发布 | 待发布 → 制卡中 | `PENDING_RELEASE->CARD_MAKING` |
| 打印 | 待打印 → 已打印 | `PENDING_PRINT->PRINTED` |
| 灌点 | 待打印 → 已发布 | `PENDING_PRINT->RELEASED` |
| 终止 | 已发布/已过期 → 已终止 | `RELEASED/EXPIRED->TERMINATED` |
| 延期 | 已过期 → 已发布 | `EXPIRED->RELEASED` |
| 余额转移 | 已过期/已终止 → 结束 | `EXPIRED/TERMINATED->END` |

#### 3.2 功能依赖推断

**数据依赖规则**：

| 功能 | depends_on | 原因 |
|------|------------|------|
| 审核合同 | [[coupon-list-submit-audit]] | 必须先送审才能审核 |
| 发布合同 | [[coupon-list-audit]] | 必须审核通过（待发布状态） |
| 打印券码 | [[coupon-list-publish]] | 必须发布成功（待打印状态） |
| 灌点 | [[coupon-list-publish]] | 必须发布成功（待打印状态） |
| 终止合同 | [[coupon-list-publish]] | 必须已发布 |
| 延期使用 | - | 从已过期恢复 |
| 余额转移 | - | 从已过期/已终止转移 |
| 变更合同信息 | [[coupon-list-publish]] | 必须已发布 |
| 申请特殊发票 | [[coupon-list-publish]] | 必须已发布 |

**新增合同三步骤依赖**：
```
coupon-list-add-contract-enterprise (步骤1)
    ↓ depends_on
coupon-list-add-contract-activity (步骤2)
    ↓ depends_on
coupon-list-add-contract-rules (步骤3)
    ↓ provides: contract_id (草稿状态)
```

#### 3.3 数据流推断

**核心数据实体**：
- `contract_id` - 合同编号（贯穿全流程）
- `audit_status` - 审核状态
- `card_status` - 制卡状态
- `print_status` - 打印状态

**数据流规则**：

| 功能 | consumes | provides |
|------|----------|----------|
| 新增合同 | 企业信息、发票信息 | `contract_id`, 状态=草稿 |
| 送审合同 | `contract_id` | 状态=待审核 |
| 审核合同 | `contract_id` | `audit_status`, 状态=待发布/草稿 |
| 发布合同 | `contract_id` | `card_status`, 状态=制卡中 |
| 打印券码 | `contract_id` | `print_status`, 状态=已打印 |
| 灌点 | `contract_id` | 状态=已发布 |
| 终止合同 | `contract_id` | 状态=已终止 |
| 延期使用 | `contract_id`, 新结束日期 | 状态=已发布 |
| 余额转移 | `contract_id` (原) | `contract_id` (新), 原合同作废 |

### 步骤 4: 更新 Frontmatter

对每个需求文档，更新 YAML frontmatter：

```yaml
---
title: 原标题
type: requirement
project: fencitihuoquan
priority: high
status: draft
state_trigger: PENDING_RELEASE->CARD_MAKING  # 新增
depends_on:                                   # 新增
- "[[coupon-list-audit]]"
consumes:                                     # 新增
- contract_id
provides:                                     # 新增
- card_status
sources:
- raw/requirements/fencitihuoquan/xxx.md
related:
- "[[coupon-list]]"
- "[[coupon-list-print]]"  # 补充关联
created: ...
updated: ...
---
```

### 步骤 5: 生成依赖关系图

更新 `wiki/requirements/fencitihuoquan/index.md`，添加依赖关系可视化：

```markdown
## 依赖关系图

\`\`\`mermaid
flowchart TD
    A[新增合同] --> B[送审合同]
    B --> C[审核合同]
    C -->|通过| D[发布合同]
    C -->|驳回| A
    D --> E[打印券码/灌点]
    E --> F[已发布状态]
    F --> G[变更合同信息]
    F --> H[终止合同]
    F --> I[申请特殊发票]
    F --> J[合同过期]
    J --> K[延期使用]
    J --> L[余额转移]
    H --> L
\`\`\`

## 功能-状态映射

| 功能 | 触发状态转换 | 前置状态 | 后置状态 |
|------|--------------|----------|----------|
| 送审合同 | DRAFT→PENDING_AUDIT | 草稿 | 待审核 |
| 审核合同 | PENDING_AUDIT→PENDING_RELEASE/DRAFT | 待审核 | 待发布/草稿 |
| 发布合同 | PENDING_RELEASE→CARD_MAKING | 待发布 | 制卡中 |
| ... | ... | ... | ... |
```

### 步骤 6: 更新日志

追加到 `wiki/log.md`：

```markdown
## YYYY-MM-DD HH:MM
- **操作**: link-requirements
- **项目**: fencitihuoquan
- **处理文档**: 22 个
- **新增关联**: X 条 depends_on, Y 条 state_trigger
- **更新页面**: 
  - wiki/requirements/fencitihuoquan/index.md
  - wiki/requirements/fencitihuoquan/active/*.md (22个)
- **发现**: 可选的发现或建议
```

---

## 截图录入工具

将截图中的需求文档内容识别为结构化文本，用于 raw → wiki 录入。

### 脚本位置

```
/root/.openclaw/workspace/scripts/ocr_image.py
```

### 功能

- 使用 Kimi K2.6 多模态模型识别截图文字
- 大图自动切分（2000px/块，150px重叠），逐块识别后拼接
- 先保存原始拼接结果，再尝试合并去重
- 支持自定义提示词

### 用法

```bash
# 基础用法
python3 /root/.openclaw/workspace/scripts/ocr_image.py <图片路径>

# 指定模型
python3 /root/.openclaw/workspace/scripts/ocr_image.py <图片路径> --model kimi-k2.6

# 自定义提示词
python3 /root/.openclaw/workspace/scripts/ocr_image.py <图片路径> --prompt "请描述这张截图中的所有文字"

# 禁用切分（小图用）
python3 /root/.openclaw/workspace/scripts/ocr_image.py <图片路径> --no-chunk
```

### 输出

- 识别结果保存为 `<图片名>.ocr.txt`
- 先输出原始拼接（保证不丢数据），再尝试合并去重

---

## 执行命令

```bash
# 执行关联补充
python3 /root/.openclaw/workspace/skills/fencitihuoquan-linker/scripts/link_requirements.py
```

---

## 输出文件

执行后生成：

```
wiki/requirements/fencitihuoquan/
├── index.md                           # 更新：添加依赖关系图
├── dependencies.md                    # 新增：依赖关系详细文档
└── active/
    └── *.md                           # 更新：补充 frontmatter
```

---

## 测试用例生成支撑

关联补充后，测试用例生成时可以：

1. **获取依赖顺序**：`depends_on` 链路 → 测试执行顺序
2. **数据准备**：`provides`/`consumes` → fixture 数据来源
3. **状态验证**：`state_trigger` → 断言期望状态

**示例**：测试"发布合同"功能时
```python
# 从 depends_on 获取前置条件
@pytest.fixture
def setup_audit_passed(setup_contract_created):
    """depends_on: coupon-list-audit → 需要先审核通过"""
    contract_id = setup_contract_created
    audit_pass(contract_id)
    return contract_id

def test_publish_contract(setup_audit_passed):
    """state_trigger: PENDING_RELEASE->CARD_MAKING"""
    contract_id = setup_audit_passed
    result = publish_contract(contract_id)
    # 从 state_trigger 获取期望状态
    assert result.status == "CARD_MAKING"
```

---

## 注意事项

1. **幂等性**：多次执行不会重复添加关联
2. **保留现有**：不覆盖已手动添加的关联
3. **冲突检测**：发现矛盾关联时记录到 log.md
4. **Git 提交**：执行完成后自动提交
