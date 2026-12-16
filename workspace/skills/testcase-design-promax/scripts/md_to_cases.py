#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Markdown 用例集 → cases.json（Excel 导出用）

用法:
    python md_to_cases.py -i 测试用例.md -o cases.json [--no-rule]

做的事:
    1. 解析 md 里所有 9 列用例表（支持一个文件多张表）
    2. 把 <br> 拆分、编号保留，转成 json_to_excel.py 认识的字段
    3. 反查「规则覆盖映射表」，把每条用例对应的 R 编号填进「相关需求」（Excel D 列）

为什么需要它:
    json_to_excel.py 吃的是 JSON，而阶段 2 的产物是 Markdown 表。没有这一步，
    每次交付都得手写一次性转换脚本，且「相关需求」列会永远空着。
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from validate_testcases import (  # noqa: E402
    COLUMNS, parse_markdown_tables, parse_rule_table, split_items,
    build_short_index, resolve_refs,
)

# 9 列 -> 禅道导出字段
FIELD_MAP = [
    ("用例编号", "用例编号"),
    ("测试类型", "测试类型"),
    ("功能模块", "模块名称"),
    ("测试标题", "用例名称"),
    ("用例级别", "优先级"),
    ("预置条件", "前置条件"),
    ("测试步骤", "操作步骤"),
    ("预期结果", "预期结果"),
    ("风险等级", "风险等级"),
]
MULTILINE = {"操作步骤", "预期结果", "前置条件"}


def build_rule_map(text):
    """返回 {用例编号: [R 编号...]} 与统计信息。"""
    rows = parse_rule_table(text)
    if not rows:
        return {}, {"rules": 0, "unresolved": []}

    # 先收集全部用例编号，才能把短名 ENTER_001 还原成 TC_WLXY_ENTER_001
    ids = set()
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("| TC_") or s.startswith("|TC_"):
            cell = s.strip("|").split("|")[0].strip()
            if cell:
                ids.add(cell)
    short_idx = build_short_index(ids)

    rule_map, unresolved = {}, []
    for rid, _section, refs, _declared in rows:
        hit, bad = resolve_refs(refs, ids, short_idx)
        if bad:
            unresolved.append((rid, bad))
        for cid in hit:
            rule_map.setdefault(cid, []).append(rid)
    for cid in rule_map:
        rule_map[cid].sort(key=lambda r: int(r[1:]))
    return rule_map, {"rules": len(rows), "unresolved": unresolved}


def markdown_to_cases(md_path, use_rule=True):
    tables, text = parse_markdown_tables(md_path)
    if not tables:
        raise ValueError("未找到用例表格（需含『用例编号』表头行）")

    rule_map, stats = build_rule_map(text) if use_rule else ({}, {"rules": 0, "unresolved": []})

    cases, seen = [], {}
    for table in tables:
        header = table["header"]
        missing = [c for c in COLUMNS if c not in header]
        if missing:
            raise ValueError("表格缺少列：" + "、".join(missing))
        for lineno, cells in table["rows"]:
            cells = cells + [""] * (len(COLUMNS) - len(cells))
            raw = {col: cells[header.index(col)] for col in COLUMNS}
            cid = raw["用例编号"].strip()
            if cid in seen:
                print(f"[WARN] 用例编号重复：{cid}（第 {seen[cid]} 行与第 {lineno} 行）", file=sys.stderr)
            seen[cid] = lineno

            case = {}
            for std, out in FIELD_MAP:
                val = raw[std].strip()
                if out in MULTILINE:
                    val = "\n".join(split_items(val))
                case[out] = val
            case["相关需求"] = "、".join(rule_map.get(cid, [])) or "—"
            cases.append(case)

    return cases, stats


def main():
    ap = argparse.ArgumentParser(description="Markdown 用例集 → cases.json（供 Excel 导出）")
    ap.add_argument("-i", "--input", required=True, help="Markdown 用例文件")
    ap.add_argument("-o", "--output", required=True, help="输出 JSON 路径")
    ap.add_argument("--no-rule", action="store_true", help="不反查规则映射（相关需求留空）")
    ap.add_argument("--skip-gate", action="store_true",
                    help="跳过阶段一门禁检查（违反门禁，仅重新导出历史已放行文件时接受）")
    args = ap.parse_args()

    try:
        from gate_check import ensure_stage1_gate
        ok, msg = ensure_stage1_gate(args.input, allow_missing=args.skip_gate)
        if not ok:
            print("拒绝转换：" + msg, file=sys.stderr)
            return 2
        print("门禁：" + msg)
        cases, stats = markdown_to_cases(args.input, use_rule=not args.no_rule)
    except (FileNotFoundError, ValueError) as e:
        print(f"错误: {e}", file=sys.stderr)
        return 1

    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(cases, ensure_ascii=False, indent=2), encoding="utf-8")

    with_rule = sum(1 for c in cases if c["相关需求"] != "—")
    print(f"已生成: {out} ｜ 用例 {len(cases)} 条")
    if not args.no_rule:
        print(f"规则映射: {stats['rules']} 条规则 ｜ 已回填相关需求 {with_rule} 条")
        if stats["unresolved"]:
            for rid, bad in stats["unresolved"][:10]:
                print(f"[WARN] {rid} 的对应用例无法解析: {'、'.join(bad[:4])}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    sys.exit(main())
