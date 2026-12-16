#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Markdown 用例集 → XMind 思维导图

用法:
    python md_to_xmind.py -i 测试用例.md -o 测试用例.xmind [--title "画布标题"]

层级:
    文件 → 模块(tag-green) → 用例(priority-N) → 前置条件(flag-green)
         → 步骤(task-start) → 预期(task-done)

设计要点（旧脚本在这里出过事故）:
    预期**全量挂载**，不按步骤序号截断。多数用例的预期条数等于步骤条数，一对一挂在
    所属步骤下；预期多于步骤时，多出的部分挂到最后一个步骤，绝不丢弃——之前丢过
    5 条用例和一批预期，就是因为脚本把"配不上步骤的预期"直接 skip 了。
"""

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from validate_testcases import parse_markdown_tables, split_items  # noqa: E402
from json_to_xmind import json_to_xmind  # noqa: E402

PRIORITY_MARKER = {"P0": "priority-1", "P1": "priority-2", "P2": "priority-3", "P3": "priority-4"}
UI_PLACEHOLDER = "（由执行人按实际系统补充）"


ITEM_NO_RE = re.compile(r"^\s*(?:\d+[.、．)]|[①-⑳]|[-*·])\s*")


def strip_item_no(text):
    """去掉条目原文自带的序号，避免与导图自动编号重复（如「1. 1.构造请求」）。"""
    return ITEM_NO_RE.sub("", str(text or "").strip())


def _doc_title(text, fallback):
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("# "):
            return s[2:].strip()
    return fallback


def build_topic(cases, title):
    modules = {}
    order = []
    for c in cases:
        mod = c["功能模块"] or "未分模块"
        if mod not in modules:
            modules[mod] = []
            order.append(mod)
        modules[mod].append(c)

    module_topics = []
    for mod in order:
        case_topics = []
        for c in modules[mod]:
            steps = split_items(c["测试步骤"])
            exps = split_items(c["预期结果"])
            if not steps:
                steps = [UI_PLACEHOLDER]

            # 预期按序号就近挂载，超出部分挂到最后一个步骤（全量保留）
            buckets = [[] for _ in steps]
            for i, e in enumerate(exps):
                buckets[min(i, len(steps) - 1)].append(e)

            step_topics = []
            for i, s in enumerate(steps, 1):
                node = {"title": f"{i}. {strip_item_no(s)}", "markers": ["task-start"]}
                if buckets[i - 1]:
                    node["topics"] = [{"title": strip_item_no(e), "markers": ["task-done"]} for e in buckets[i - 1]]
                step_topics.append(node)

            pre = {"title": f"【前置】{strip_item_no(c['预置条件'])}", "markers": ["flag-green"], "topics": step_topics}
            case_topics.append({
                "title": f"{c['用例编号']} {c['测试标题']}",
                "markers": [PRIORITY_MARKER.get(c["用例级别"].upper(), "priority-3")],
                "topics": [pre],
            })

        module_topics.append({"title": mod, "markers": ["tag-green"], "topics": case_topics})

    return [{
        "title": title,
        "structure": "org.xmind.ui.logic.right",
        "topic": {"title": title, "topics": module_topics},
    }]


def main():
    ap = argparse.ArgumentParser(description="Markdown 用例集 → XMind（预期全量挂载，不丢项）")
    ap.add_argument("-i", "--input", required=True, help="Markdown 用例文件")
    ap.add_argument("-o", "--output", required=True, help="输出 .xmind 路径")
    ap.add_argument("--title", default=None, help="画布标题（默认取文件首个一级标题）")
    ap.add_argument("--skip-gate", action="store_true",
                    help="跳过阶段一门禁检查（违反门禁，仅在重新导出历史已放行文件时接受，会在输出中声明）")
    args = ap.parse_args()

    try:
        tables, text = parse_markdown_tables(args.input)
    except FileNotFoundError:
        print(f"错误: 文件不存在 {args.input}", file=sys.stderr)
        return 1
    if not tables:
        print("错误: 未找到用例表格（需含『用例编号』表头行）", file=sys.stderr)
        return 1

    # 阶段一门禁硬闸：阻塞问题未清时，禁止把用例导成可流转的交付件
    try:
        from gate_check import ensure_stage1_gate
    except Exception as e:  # 缺脚本时不静默放行
        print(f"错误: 无法加载门禁脚本 gate_check.py（{e}）", file=sys.stderr)
        return 2
    ok, msg = ensure_stage1_gate(args.input, allow_missing=args.skip_gate)
    if not ok:
        print("拒绝导出：" + msg, file=sys.stderr)
        print("阶段一门禁未放行前，只允许交付四份过程文档（业务理解表 / 数据基线 / 评审报告 / 补充确认单）。",
              file=sys.stderr)
        return 2
    print("门禁：" + msg)

    cases = []
    for table in tables:
        header = table["header"]
        for _lineno, cells in table["rows"]:
            cells = cells + [""] * (9 - len(cells))
            row = {col: cells[header.index(col)] if col in header else "" for col in
                   ["用例编号", "测试标题", "功能模块", "用例级别", "预置条件", "测试步骤", "预期结果"]}
            if row["用例编号"]:
                cases.append(row)

    title = args.title or _doc_title(text, Path(args.input).stem)
    data = build_topic(cases, title)
    out = json_to_xmind(data, args.output)

    n_exp = sum(len(split_items(c["预期结果"])) for c in cases)
    print(f"已生成: {out} ｜ 用例 {len(cases)} 条 ｜ 模块 "
          f"{len({c['功能模块'] for c in cases})} 个 ｜ 预期节点 {n_exp} 条（全量挂载）")
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    sys.exit(main())
