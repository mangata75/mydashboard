#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
阶段门禁机检（v3.6.6 新增）

用途：把「阶段一不通过就停下」从文字约束变成可执行的硬闸。阻塞问题未答复时，
      本脚本退出码为 1，并写入失败凭证；`md_to_xmind.py` / `json_to_excel.py` /
      `validate_testcases.py` 读到失败凭证即拒绝产出，不再依赖执行者自觉。

用法:
    python gate_check.py --stage 1 -i 需求评审报告.md
    python gate_check.py --stage 1 -i 需求评审报告.md --allow-assumption
    python gate_check.py --stage 1 --status            # 查看当前目录凭证
    python gate_check.py --stage 1 -i x.md --json

判定口径（阶段一）:
    1. 必须存在《需求补充确认单》表（表头含「确认结论」），否则判凭证缺失 -> FAIL。
    2. 确认单每行状态为「已确认」才算已答；「按假设」只有加 --allow-assumption
       （代表使用者书面授权按假设推进）才计已答；待答复/待确认/空白/— 一律阻塞。
    3. 《需求评审报告》「阻塞问题」表里的每个 Q 编号，必须在确认单里以已答状态出现。

退出码: 0 通过（写 .gate_stage1.json，status=PASS）
        1 不通过（写 .gate_stage1.json，status=FAIL，含阻塞清单）
        2 参数或读取错误
仅依赖 Python 标准库。
"""

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

VERSION = "3.6.6"
GATE_FILE = ".gate_stage1.json"

# 状态判定
RESOLVED = ("已确认", "已答复", "已关闭", "通过", "pass")
ASSUMED = ("按假设", "假设推进", "按假设推进")
PENDING_HINT = ("待答复", "待确认", "未回复", "待定", "待补", "?", "？")
EMPTY = ("", "—", "-", "/", "无", "n/a", "N/A")


def _cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def _is_sep(cells):
    return all(re.fullmatch(r":?-{2,}:?", c) or c == "" for c in cells)


def parse_tables(text):
    """返回 [(header, rows, start_line, context)]。

    context 为表格上方最近一行非表格文字（通常是「3.1 阻塞问题」这类小节标题），
    用于把没有「阻塞」表头的老格式阻塞表也认出来。
    """
    out = []
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        if lines[i].strip().startswith("|"):
            header = _cells(lines[i])
            rows = []
            ctx = ""
            k = i - 1
            while k >= 0:
                s = lines[k].strip()
                if s and not s.startswith("|"):
                    ctx = s
                    break
                k -= 1
            j = i + 1
            if j < len(lines) and _is_sep(_cells(lines[j])):
                j += 1
                while j < len(lines) and lines[j].strip().startswith("|"):
                    rows.append((j + 1, _cells(lines[j])))
                    j += 1
                out.append((header, rows, i + 1, ctx))
                i = j
                continue
        i += 1
    return out


def _find_col(header, *keys):
    for idx, name in enumerate(header):
        for k in keys:
            if k in name:
                return idx
    return -1


def _cell(cells, idx):
    if idx < 0 or idx >= len(cells):
        return ""
    return cells[idx].strip()


def collect_blocking(text, allow_assumption):
    """返回 (confirm_rows, blockers, missing_reason_list)。"""
    tables = parse_tables(text)
    confirm_rows = []      # [(编号, 问题, 状态, 已答?)]
    report_blockers = []   # [(编号, 问题)]
    has_confirm_table = False

    for header, rows, _ln, ctx in tables:
        h_all = " ".join(header)
        c_id = _find_col(header, "编号", "ID", "#")
        # 确认单表：表头含「确认结论」
        if "确认结论" in h_all:
            has_confirm_table = True
            c_q = _find_col(header, "原问题", "问题")
            c_status = _find_col(header, "状态")
            for _ln, cells in rows:
                qid = _cell(cells, c_id)
                q = _cell(cells, c_q)
                st = _cell(cells, c_status)
                if not qid and not q:
                    continue
                ok = False
                if any(k in st for k in RESOLVED):
                    ok = True
                elif any(k in st for k in ASSUMED):
                    ok = allow_assumption
                confirm_rows.append((qid, q, st, ok))
            continue
        # 阻塞问题表：表头或上方小节标题含「阻塞」，且表内有「问题」列
        if ("阻塞" in h_all or "阻塞" in ctx) and "问题" in h_all:
            c_q = _find_col(header, "问题")
            for _ln, cells in rows:
                qid = _cell(cells, c_id)
                q = _cell(cells, c_q)
                if not qid and not q:
                    continue
                report_blockers.append((qid, q))

    blockers = []
    reasons = []

    if not has_confirm_table:
        reasons.append("未找到《需求补充确认单》表（表头需含「确认结论」）：阶段一凭证缺失，"
                       "无法证明阻塞问题已答")

    answered = {qid for qid, _q, _s, ok in confirm_rows if ok and qid}

    for qid, q, st, ok in confirm_rows:
        if ok:
            continue
        tag = st or "空"
        blockers.append(f"{qid or '未编号'}（状态：{tag}）{q[:60]}")

    for qid, q in report_blockers:
        if qid and qid in answered:
            continue
        if qid and any(b.startswith(qid) for b in blockers):
            continue
        blockers.append(f"{qid or '未编号'}（阻塞表未在确认单中答复）{q[:60]}")

    return confirm_rows, blockers, reasons


def _sha256(path):
    h = hashlib.sha256()
    h.update(Path(path).read_bytes())
    return h.hexdigest()


def write_gate(input_path, status, blockers, reasons, stage=1):
    p = Path(input_path)
    gate = {
        "stage": stage,
        "status": status,
        "source": str(p.resolve()),
        "sha256": _sha256(p),
        "blockers": blockers,
        "reasons": reasons,
        "tool": f"gate_check.py v{VERSION}",
    }
    out = p.parent / GATE_FILE
    out.write_text(json.dumps(gate, ensure_ascii=False, indent=2), encoding="utf-8")
    return out


def read_gate(folder):
    f = Path(folder) / GATE_FILE
    if not f.exists():
        return None
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except Exception:
        return None


def ensure_stage1_gate(md_path, allow_missing=False):
    """供导出脚本调用：返回 (ok, message)。"""
    folder = Path(md_path).parent
    gate = read_gate(folder) or read_gate(Path.cwd())
    if not gate:
        if allow_missing:
            return True, "未找到阶段一放行凭证，已按 --skip-gate 放行（违反门禁，需在交付说明中声明）"
        return False, (f"未找到阶段一放行凭证 {GATE_FILE}：先运行 "
                       f"`python scripts/gate_check.py --stage 1 -i <需求评审报告或确认单>.md`，"
                       f"通过后才会生成凭证。阻塞问题未清时禁止导出。")
    if gate.get("status") != "PASS":
        bl = gate.get("blockers") or []
        shown = "；".join(bl[:5])
        more = "" if len(bl) <= 5 else f" 等 {len(bl)} 条"
        return False, (f"阶段一门禁未放行（{GATE_FILE} status={gate.get('status')}）："
                       f"{shown}{more}。先答复阻塞问题，或明确授权按假设推进后重跑 gate_check.py。")
    return True, f"阶段一门禁已放行（凭证 {GATE_FILE}，源文件 sha256 前 8 位 {str(gate.get('sha256'))[:8]}）"


def main():
    ap = argparse.ArgumentParser(description=f"阶段门禁机检 v{VERSION}")
    ap.add_argument("--stage", type=int, default=1, choices=[1], help="门禁阶段（当前支持 1）")
    ap.add_argument("-i", "--input", help="需求评审报告 / 需求补充确认单 的 Markdown 文件")
    ap.add_argument("--allow-assumption", action="store_true",
                    help="使用者已书面授权「按假设推进」，此时「按假设」计为已答")
    ap.add_argument("--status", action="store_true", help="只打印当前目录凭证状态")
    ap.add_argument("--json", action="store_true", help="以 JSON 输出")
    args = ap.parse_args()

    if args.status:
        gate = read_gate(Path.cwd())
        if not gate:
            print(f"无凭证：当前目录没有 {GATE_FILE}")
            return 1
        print(json.dumps(gate, ensure_ascii=False, indent=2))
        return 0 if gate.get("status") == "PASS" else 1

    if not args.input:
        ap.error("需要 -i 指定评审报告或确认单 Markdown")

    p = Path(args.input)
    if not p.exists():
        print(f"错误: 文件不存在 {p}", file=sys.stderr)
        return 2
    text = p.read_text(encoding="utf-8-sig", errors="replace")

    confirm_rows, blockers, reasons = collect_blocking(text, args.allow_assumption)
    ok = not blockers and not reasons
    status = "PASS" if ok else "FAIL"
    gate_path = write_gate(p, status, blockers, reasons, args.stage)

    if args.json:
        print(json.dumps({"status": status, "blockers": blockers, "reasons": reasons,
                          "confirm_rows": len(confirm_rows), "gate_file": str(gate_path)},
                         ensure_ascii=False, indent=2))
    else:
        print("=" * 62)
        print(f"阶段{args.stage}门禁机检 v{VERSION}")
        print("=" * 62)
        print(f"  确认单条目：{len(confirm_rows)} 条 ｜ 阻塞未答：{len(blockers)} 条")
        for r in reasons:
            print(f"  [ERR ] {r}")
        for b in blockers:
            print(f"  [阻塞] {b}")
        print("-" * 62)
        if ok:
            print("结论：放行 ｜ 允许进入阶段二，导出脚本可用")
            print(f"凭证：{gate_path}")
        else:
            print("结论：拦下 ｜ 停在阶段一，禁止产出用例表与导出件")
            print("放行需满足其一：① 逐条答复阻塞问题并填「已确认」；"
                  "② 使用者书面授权按假设推进，加 --allow-assumption 重跑")
            print(f"凭证：{gate_path}")
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    sys.exit(main())
