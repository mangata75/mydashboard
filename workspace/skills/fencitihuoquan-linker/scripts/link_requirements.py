#!/usr/bin/env python3
"""
分次提货券需求文档关联补充脚本
扫描所有需求文档，自动推断并补充 state_trigger、depends_on、consumes、provides
"""

import os
import re
import sys
from pathlib import Path
from datetime import datetime

# 路径配置
HSC_KB = Path("/root/.openclaw/workspace/hsc-kb")
WIKI_REQ = HSC_KB / "wiki/requirements/fencitihuoquan/active"
INDEX_PATH = HSC_KB / "wiki/requirements/fencitihuoquan/index.md"
LOG_PATH = HSC_KB / "wiki/log.md"

# ===== 状态机定义 =====
STATE_TRANSITIONS = {
    "submit-audit": {"trigger": "DRAFT->PENDING_AUDIT", "pre_state": "草稿", "post_state": "待审核"},
    "audit": {"trigger": "PENDING_AUDIT->PENDING_RELEASE/DRAFT", "pre_state": "待审核", "post_state": "待发布/草稿"},
    "publish": {"trigger": "PENDING_RELEASE->CARD_MAKING", "pre_state": "待发布", "post_state": "制卡中"},
    "print": {"trigger": "PENDING_PRINT->PRINTED", "pre_state": "待打印", "post_state": "已打印"},
    "inject": {"trigger": "PENDING_PRINT->RELEASED", "pre_state": "待打印", "post_state": "已发布"},
    "terminate": {"trigger": "RELEASED/EXPIRED->TERMINATED", "pre_state": "已发布/已过期", "post_state": "已终止"},
    "extend-expiry": {"trigger": "EXPIRED->RELEASED", "pre_state": "已过期", "post_state": "已发布"},
    "balance-transfer": {"trigger": "EXPIRED/TERMINATED->END", "pre_state": "已过期/已终止", "post_state": "结束"},
    "edit-contract": {"trigger": "DRAFT->DRAFT", "pre_state": "草稿/待发布", "post_state": "草稿/待发布"},
    "edit-contract-info": {"trigger": "RELEASED->RELEASED", "pre_state": "已发布", "post_state": "已发布"},
}

# ===== 功能依赖映射 =====
DEPENDS_ON = {
    "coupon-list-audit": ["[[coupon-list-submit-audit]]"],
    "coupon-list-publish": ["[[coupon-list-audit]]"],
    "coupon-list-print": ["[[coupon-list-publish]]"],
    "coupon-list-inject": ["[[coupon-list-publish]]"],
    "coupon-list-terminate": ["[[coupon-list-publish]]"],
    "coupon-list-extend-expiry": [],
    "coupon-list-balance-transfer": [],
    "coupon-list-edit-contract-info": ["[[coupon-list-publish]]"],
    "coupon-list-apply-special-invoice": ["[[coupon-list-publish]]"],
    "coupon-list-edit-invoice": ["[[coupon-list-publish]]"],
    "coupon-list-edit-vat-invoice": ["[[coupon-list-publish]]"],
    "coupon-list-ebs-code": ["[[coupon-list-publish]]"],
    "coupon-list-get-token": ["[[coupon-list-publish]]"],
    "coupon-list-export-coupon-range": ["[[coupon-list-publish]]"],
    "coupon-list-add-contract-activity": ["[[coupon-list-add-contract-enterprise]]"],
    "coupon-list-add-contract-rules": ["[[coupon-list-add-contract-activity]]"],
}

# ===== 数据流映射 =====
DATA_FLOW = {
    "coupon-list-add-contract-enterprise": {
        "consumes": ["企业信息", "发票信息", "合同信息"],
        "provides": ["contract_id", "状态=草稿"],
    },
    "coupon-list-add-contract-activity": {
        "consumes": ["contract_id", "活动信息"],
        "provides": ["activity_id"],
    },
    "coupon-list-add-contract-rules": {
        "consumes": ["contract_id", "activity_id"],
        "provides": ["rule_id", "合同创建完成"],
    },
    "coupon-list-submit-audit": {
        "consumes": ["contract_id"],
        "provides": ["状态=待审核"],
    },
    "coupon-list-audit": {
        "consumes": ["contract_id"],
        "provides": ["audit_status", "状态=待发布/草稿"],
    },
    "coupon-list-publish": {
        "consumes": ["contract_id", "audit_status"],
        "provides": ["card_status", "状态=制卡中"],
    },
    "coupon-list-print": {
        "consumes": ["contract_id", "card_status"],
        "provides": ["print_status", "状态=已打印"],
    },
    "coupon-list-inject": {
        "consumes": ["contract_id"],
        "provides": ["状态=已发布"],
    },
    "coupon-list-terminate": {
        "consumes": ["contract_id"],
        "provides": ["状态=已终止"],
    },
    "coupon-list-extend-expiry": {
        "consumes": ["contract_id", "新结束日期"],
        "provides": ["状态=已发布", "延期记录"],
    },
    "coupon-list-balance-transfer": {
        "consumes": ["contract_id(原)"],
        "provides": ["contract_id(新)", "原合同作废"],
    },
    "coupon-list-edit-contract-info": {
        "consumes": ["contract_id", "变更信息"],
        "provides": ["变更记录"],
    },
    "coupon-list-apply-special-invoice": {
        "consumes": ["contract_id", "发票信息"],
        "provides": ["发票申请记录"],
    },
}

# ===== 关键词关联映射 =====
KEYWORD_RELATED = {
    "coupon-list-edit-invoice": ["[[coupon-list-add-contract-enterprise]]", "[[coupon-list-apply-special-invoice]]"],
    "coupon-list-edit-vat-invoice": ["[[coupon-list-add-contract-enterprise]]", "[[coupon-list-apply-special-invoice]]"],
    "coupon-list-ebs-code": ["[[coupon-list-publish]]"],
    "coupon-list-get-token": ["[[coupon-list-inject]]"],
    "coupon-list-log": ["[[coupon-list]]"],
    "coupon-list-detail": ["[[coupon-list]]"],
    "coupon-list-export-coupon-range": ["[[coupon-list-print]]"],
}


def parse_frontmatter(content: str) -> tuple[dict, str, str]:
    """解析 YAML frontmatter，返回 (metadata, frontmatter_str, body)"""
    match = re.match(r'^---\n(.*?)\n---\n(.*)', content, re.DOTALL)
    if not match:
        return {}, "", content

    fm_str = match.group(1)
    body = match.group(2)
    metadata = {}

    for line in fm_str.split('\n'):
        line = line.strip()
        if ':' in line and not line.startswith('-'):
            key, _, val = line.partition(':')
            key = key.strip()
            val = val.strip()
            if val.startswith('[') or val.startswith('"') or val.startswith("'"):
                metadata[key] = val
            else:
                metadata[key] = val

    return metadata, fm_str, body


def update_frontmatter(content: str, doc_id: str) -> tuple[str, dict]:
    """更新文档的 frontmatter，补充关联字段。返回 (新内容, 变更统计)"""
    metadata, fm_str, body = parse_frontmatter(content)
    changes = {"added": [], "updated": []}

    # 1. state_trigger
    trigger = None
    for key, info in STATE_TRANSITIONS.items():
        if key in doc_id:
            trigger = info["trigger"]
            break

    if trigger and "state_trigger" not in metadata:
        changes["added"].append(f"state_trigger: {trigger}")
    elif trigger and metadata.get("state_trigger", "") != trigger:
        changes["updated"].append(f"state_trigger: {metadata.get('state_trigger', '')} → {trigger}")

    # 2. depends_on
    deps = DEPENDS_ON.get(doc_id, [])
    existing_related = metadata.get("related", "")
    
    # 过滤掉 depends_on 中已在 related 里的项
    new_deps = []
    for dep in deps:
        if dep.strip('[]\"') not in existing_related:
            new_deps.append(dep)
    
    if deps and "depends_on" not in metadata:
        changes["added"].append(f"depends_on: {len(deps)} 项")
    elif new_deps:
        changes["updated"].append(f"depends_on: 新增 {len(new_deps)} 项")

    # 3. data flow
    flow = DATA_FLOW.get(doc_id, {})
    consumes = flow.get("consumes", [])
    provides = flow.get("provides", [])

    if consumes and "consumes" not in metadata:
        changes["added"].append(f"consumes: {consumes}")
    if provides and "provides" not in metadata:
        changes["added"].append(f"provides: {provides}")

    # 4. keyword related
    kw_related = KEYWORD_RELATED.get(doc_id, [])
    if kw_related:
        for rel in kw_related:
            rel_name = rel.strip('[]\"')
            if rel_name not in existing_related:
                if "related" in metadata and metadata["related"] != "N/A":
                    # 追加到 related
                    pass
                changes["added"].append(f"related+={rel_name}")

    # 构建新 frontmatter
    new_fm_lines = []
    existing_keys = set()
    
    for line in fm_str.split('\n'):
        stripped = line.strip()
        if ':' in stripped and not stripped.startswith('-'):
            key = stripped.split(':')[0].strip()
            existing_keys.add(key)
            
            # 更新 related 字段
            if key == "related" and kw_related:
                # 找到现有 related 的结束位置，追加新关联
                new_fm_lines.append(line)
                for rel in kw_related:
                    rel_name = rel.strip('[]\"')
                    if rel_name not in stripped:
                        new_fm_lines.append(f"- \"{rel}\"")
                continue
        
        new_fm_lines.append(line)
    
    # 添加新字段
    if trigger and "state_trigger" not in existing_keys:
        new_fm_lines.append(f"state_trigger: {trigger}")
    
    if deps and "depends_on" not in existing_keys:
        new_fm_lines.append("depends_on:")
        for dep in deps:
            new_fm_lines.append(f"- \"{dep}\"")
    
    if consumes and "consumes" not in existing_keys:
        new_fm_lines.append("consumes:")
        for c in consumes:
            new_fm_lines.append(f"- {c}")
    
    if provides and "provides" not in existing_keys:
        new_fm_lines.append("provides:")
        for p in provides:
            new_fm_lines.append(f"- {p}")

    new_fm = '\n'.join(new_fm_lines)
    new_content = f"---\n{new_fm}\n---\n{body}"
    
    return new_content, changes


def generate_dependency_graph() -> str:
    """生成 Mermaid 依赖关系图"""
    return """## 依赖关系图

```mermaid
flowchart TD
    subgraph 创建阶段
        A1[新增合同-企业信息] --> A2[新增合同-活动信息]
        A2 --> A3[新增合同-提货券规则]
    end
    
    subgraph 审核阶段
        A3 --> B[送审合同]
        B --> C[审核合同]
        C -->|通过| D[发布合同]
        C -->|驳回| A1
    end
    
    subgraph 制卡打印阶段
        D --> E1[打印券码]
        D --> E2[灌点]
    end
    
    subgraph 运营阶段
        E1 --> F[已发布]
        E2 --> F
        F --> G[变更合同信息]
        F --> H[申请特殊发票]
        F --> I[修改开票信息]
        F --> J[修改专票]
        F --> K[EBS代码]
        F --> L[获取口令]
    end
    
    subgraph 结束阶段
        F --> M[终止合同]
        F --> N[合同过期]
        N --> O[延期使用]
        N --> P[余额转移]
        M --> P
    end
```"""


def generate_state_mapping_table() -> str:
    """生成功能-状态映射表"""
    rows = []
    for doc_id, info in STATE_TRANSITIONS.items():
        wikilink = f"[[{doc_id}]]"
        rows.append(f"| {wikilink} | {info['trigger']} | {info['pre_state']} | {info['post_state']} |")
    
    table = """## 功能-状态映射

| 功能 | 触发状态转换 | 前置状态 | 后置状态 |
|------|--------------|----------|----------|
"""
    table += '\n'.join(rows)
    return table


def update_index():
    """更新项目索引，添加依赖关系图和状态映射"""
    with open(INDEX_PATH, 'r') as f:
        content = f.read()
    
    # 检查是否已有依赖关系图
    if "依赖关系图" in content:
        print("  索引已包含依赖关系图，跳过")
        return
    
    # 在文件末尾追加
    dep_graph = generate_dependency_graph()
    state_map = generate_state_mapping_table()
    
    append_content = f"\n\n---\n\n{dep_graph}\n\n{state_map}\n"
    
    with open(INDEX_PATH, 'a') as f:
        f.write(append_content)
    
    print("  ✅ 索引已更新（添加依赖关系图 + 状态映射）")


def append_log(stats: dict):
    """追加操作日志"""
    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    
    log_entry = f"""
## {now}
- **操作**: link-requirements
- **项目**: fencitihuoquan
- **处理文档**: {stats['total']} 个
- **新增关联**: {stats['added']} 条
- **更新关联**: {stats['updated']} 条
- **更新页面**: 
  - wiki/requirements/fencitihuoquan/index.md
  - wiki/requirements/fencitihuoquan/active/*.md ({stats['total']}个)
- **发现**: {stats.get('notes', '无')}
"""
    
    with open(LOG_PATH, 'a') as f:
        f.write(log_entry)
    
    print(f"  ✅ 日志已追加")


def main():
    print("=" * 50)
    print(" 分次提货券需求关联补充")
    print("=" * 50)
    
    if not WIKI_REQ.exists():
        print(f"❌ 需求目录不存在: {WIKI_REQ}")
        sys.exit(1)
    
    docs = sorted(WIKI_REQ.glob("*.md"))
    print(f"\n扫描到 {len(docs)} 个需求文档\n")
    
    stats = {"total": 0, "added": 0, "updated": 0, "notes": []}
    
    for doc_path in docs:
        doc_id = doc_path.stem  # 文件名（不含 .md）
        stats["total"] += 1
        
        with open(doc_path, 'r') as f:
            content = f.read()
        
        new_content, changes = update_frontmatter(content, doc_id)
        
        if changes["added"] or changes["updated"]:
            with open(doc_path, 'w') as f:
                f.write(new_content)
            
            added = len(changes["added"])
            updated = len(changes["updated"])
            stats["added"] += added
            stats["updated"] += updated
            
            print(f"  📝 {doc_id}: +{added} 新增, ~{updated} 更新")
            for c in changes["added"]:
                print(f"     + {c}")
            for c in changes["updated"]:
                print(f"     ~ {c}")
        else:
            print(f"  ⏭️  {doc_id}: 无需更新")
    
    print(f"\n--- 更新索引 ---")
    update_index()
    
    print(f"\n--- 追加日志 ---")
    append_log(stats)
    
    # Git 提交
    print(f"\n--- Git 提交 ---")
    os.system(f"cd {HSC_KB} && git add -A && git commit -m 'feat: 补充需求关联关系 (state_trigger/depends_on/data_flow)' 2>&1 | tail -3")
    
    print(f"\n{'=' * 50}")
    print(f" ✅ 完成！处理 {stats['total']} 个文档")
    print(f"    新增关联: {stats['added']} 条")
    print(f"    更新关联: {stats['updated']} 条")
    print(f"{'=' * 50}")


if __name__ == "__main__":
    main()
