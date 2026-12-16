#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
JSON -> Excel（禅道 22 列模板）转换工具 · v2

用法:
    python json_to_excel.py -i cases.json -o ./测试用例.xlsx [-t 自定义模板.xlsx] [-s 用例]

输入 JSON：数组，字段名支持 9 列标准名与常见别名。
    [{
      "用例编号": "TC_ITEM_ADD_001",
      "测试类型": "功能测试",
      "模块名称": "商品管理/新增",      // 亦可用 "功能模块"
      "用例名称": "必填项齐全保存成功",  // 亦可用 "测试标题"
      "优先级": "P0",                   // 亦可用 "用例级别"；P0-P3 自动映射为 1-4
      "前置条件": "...",                // 亦可用 "预置条件"
      "操作步骤": "1.xxx\\n2.xxx",      // 亦可用 "测试步骤"
      "预期结果": "1.xxx\\n2.xxx",
      "风险等级": "高",                 // 写入「关键词」列，格式：风险-高
      "相关需求": "REQ-ITEM-001"        // 可选，写入 D 列
    }]

列映射（模板「用例」sheet）:
    A 用例编号 | C 所属模块 | D 相关需求 | E 用例标题 | F 前置条件
    G 步骤 | H 预期 | I 关键词(风险) | J 优先级 | L 用例类型
    O 结果 / N 用例状态 留空（执行阶段回填）

依赖: openpyxl
"""

import argparse
import json
import os
import shutil
import sys
from pathlib import Path
from typing import Dict, List, Optional

from openpyxl import load_workbook

DEFAULT_TEMPLATE_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "templates", "Excel模版.xlsx"
)

# 标准字段 -> 别名
ALIAS = {
    "用例编号": ["用例编号", "编号", "case_id"],
    "测试类型": ["测试类型", "用例类型", "类型"],
    "模块名称": ["模块名称", "功能模块", "所属模块", "模块"],
    "用例名称": ["用例名称", "测试标题", "用例标题", "标题"],
    "优先级": ["用例级别", "优先级", "级别"],
    "前置条件": ["预置条件", "前置条件"],
    "操作步骤": ["测试步骤", "操作步骤", "步骤"],
    "预期结果": ["预期结果", "期望结果"],
    "风险等级": ["风险等级", "风险"],
    "相关需求": ["相关需求", "需求编号", "需求ID"],
}

# 标准字段 -> Excel 列
COLUMN_MAP = {
    "用例编号": "A",
    "模块名称": "C",
    "相关需求": "D",
    "用例名称": "E",
    "前置条件": "F",
    "操作步骤": "G",
    "预期结果": "H",
    "优先级": "J",
    "测试类型": "L",
}
RISK_COLUMN = "I"  # 关键词列，放 风险-高/中/低

LEVEL_TO_ZENTAO = {"P0": "1", "P1": "2", "P2": "3", "P3": "4",
                   "1": "1", "2": "2", "3": "3", "4": "4"}

# 后处理用：禅道模板的数据区列宽（只调承载长文本的列，其余保持模板原样）
COL_WIDTHS = {"A": 22, "B": 12, "C": 24, "D": 12, "E": 32, "F": 40, "G": 52,
              "H": 58, "I": 12, "J": 8, "K": 10, "L": 12}
DATE_PLACEHOLDER = "0000-00-00"
LAST_COL = 22


def _polish(ws, data_end: int, keep_note: bool = True) -> Dict:
    """把模板留下的占位行与占位值清干净，让导出的文件可以直接打开使用。

    模板自带 1001 行数据区，每行都预填了 `1. \\n2. \\n3. `、日期 `0000-00-00`，
    直接写入会在交付件里留下几百行垃圾；冻结窗格也在 F2 而不是表头行。
    """
    last_row = ws.max_row

    # 1) 先备份模板底部的导入说明（最后一行的长文本）
    note, note_at = None, None
    if keep_note:
        for r in range(last_row, data_end, -1):
            v = ws.cell(r, 1).value
            if isinstance(v, str) and len(v.strip()) > 10:
                note, note_at = v, r
                break

    # 2) 删行前必须拆掉所有合并区，否则 openpyxl 会破坏合并结构
    for rng in list(ws.merged_cells.ranges):
        ws.unmerge_cells(str(rng))

    # 3) 清数据区的日期占位
    for r in range(2, data_end + 1):
        for col in ("R", "T"):
            if ws[f"{col}{r}"].value == DATE_PLACEHOLDER:
                ws[f"{col}{r}"].value = None

    # 4) 删除数据区之后的全部模板行
    if last_row > data_end:
        ws.delete_rows(data_end + 1, last_row - data_end)

    # 5) 说明行移到独立 sheet——留在数据区会被当成一条用例（导入时脏数据）
    if note:
        wb = ws.parent
        name = "填写说明"
        sh = wb[name] if name in wb.sheetnames else wb.create_sheet(name)
        sh["A1"] = "模板填写说明（禅道原文，供导入时参考）"
        sh["A2"] = note
        sh.column_dimensions["A"].width = 110
        from copy import copy as _copy
        _f = _copy(sh["A1"].font)
        _f.bold = True
        sh["A1"].font = _f
        try:
            from openpyxl.styles import Alignment
            sh["A2"].alignment = Alignment(wrap_text=True, vertical="top")
        except Exception:
            pass

    # 6) 清掉残留行高，交给 Excel 按内容自适应
    for r in list(ws.row_dimensions.keys()):
        if r > data_end:
            del ws.row_dimensions[r]
    for r in range(2, data_end + 1):
        if r in ws.row_dimensions:
            del ws.row_dimensions[r]

    # 7) 列宽 / 冻结表头 / 筛选
    for col, w in COL_WIDTHS.items():
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:V{data_end}"

    return {"removed_rows": max(0, last_row - data_end),
            "note_sheet": "填写说明" if note else None}


def _normalize(case: Dict) -> Dict:
    out = {}
    for std, aliases in ALIAS.items():
        for a in aliases:
            if a in case and case[a] not in (None, ""):
                out[std] = str(case[a]).strip()
                break
    return out


def json_to_excel(json_data: List[Dict], output_path: str,
                  template_path: Optional[str] = None,
                  sheet_name: str = "用例",
                  polish: bool = True) -> Dict:
    """将用例 JSON 写入 Excel 模板副本，返回结果字典。"""
    result = {"success": False, "file_path": None, "message": "", "count": 0}

    if not json_data or not isinstance(json_data, list):
        result["message"] = "输入数据为空或格式错误（应为数组）"
        return result

    template_path = template_path or DEFAULT_TEMPLATE_PATH
    if not os.path.exists(template_path):
        result["message"] = f"模板文件不存在: {template_path}"
        return result

    output_dir = os.path.dirname(os.path.abspath(output_path))
    os.makedirs(output_dir, exist_ok=True)
    if not output_path.lower().endswith(".xlsx"):
        output_path += ".xlsx"

    try:
        shutil.copy2(template_path, output_path)
        wb = load_workbook(output_path)
        ws = wb[sheet_name] if sheet_name in wb.sheetnames else wb[wb.sheetnames[0]]

        start_row = 2
        for idx, raw in enumerate(json_data):
            case = _normalize(raw)
            row = start_row + idx

            for field, col in COLUMN_MAP.items():
                if field in case:
                    ws[f"{col}{row}"].value = case[field]

            # 优先级 P0-P3 -> 禅道 1-4
            if "优先级" in case:
                ws[f"J{row}"].value = LEVEL_TO_ZENTAO.get(case["优先级"].upper(), case["优先级"])

            # 风险等级写入关键词列
            if "风险等级" in case:
                ws[f"{RISK_COLUMN}{row}"].value = f"风险-{case['风险等级']}"

            # 设计阶段不填执行字段
            ws[f"N{row}"].value = None   # 用例状态
            ws[f"O{row}"].value = None   # 结果

        data_end = start_row + len(json_data) - 1
        meta = _polish(ws, data_end) if polish else {}

        wb.save(output_path)
        result.update(success=True, file_path=output_path,
                      message=f"成功生成文件: {os.path.basename(output_path)}",
                      count=len(json_data),
                      removed_rows=meta.get("removed_rows", 0))
    except Exception as e:
        result["message"] = f"生成失败: {e}"
        if os.path.exists(output_path):
            try:
                os.remove(output_path)
            except OSError:
                pass
    return result


def _parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(
        description="将 JSON 用例转换为 Excel（禅道模板）",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="示例:\n  python json_to_excel.py -i cases.json -o ./测试用例.xlsx",
    )
    ap.add_argument("-i", "--input", required=True, help="输入 JSON 路径")
    ap.add_argument("-o", "--output", required=True, help="输出 xlsx 路径")
    ap.add_argument("-t", "--template", default=None, help="自定义 Excel 模板路径（可选）")
    ap.add_argument("-s", "--sheet", default="用例", help="写入的 sheet 名（默认：用例）")
    ap.add_argument("--skip-gate", action="store_true",
                    help="跳过阶段一门禁检查（违反门禁，仅重新导出历史已放行文件时接受）")
    ap.add_argument("--no-polish", action="store_true",
                    help="不清理模板占位行（默认会删空行、清 0000-00-00、设列宽与冻结表头）")
    return ap.parse_args()


def _load_json_file(file_path: str) -> List[Dict]:
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"文件不存在: {file_path}")
    if not path.is_file():
        raise ValueError(f"路径不是文件: {file_path}")
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as e:
        raise ValueError(f"JSON 解析错误: {e}")
    if isinstance(data, dict):
        for key in ("cases", "testcases", "用例", "data"):
            if key in data and isinstance(data[key], list):
                data = data[key]
                break
    if not isinstance(data, list):
        raise ValueError("JSON 根元素必须是数组")
    return data


def main() -> int:
    args = _parse_args()
    try:
        from gate_check import ensure_stage1_gate
        ok, msg = ensure_stage1_gate(args.input, allow_missing=args.skip_gate)
        if not ok:
            print("拒绝导出：" + msg, file=sys.stderr)
            return 2
        print("门禁：" + msg)
        cases = _load_json_file(args.input)
        res = json_to_excel(cases, args.output, args.template, args.sheet,
                            polish=not args.no_polish)
        if res["success"]:
            print(f"Excel 已生成: {res['file_path']}")
            print(f"共写入 {res['count']} 条用例")
            if not args.no_polish:
                print(f"已清理模板占位行 {res.get('removed_rows', 0)} 行（列宽/冻结表头/筛选已设置）")
            return 0
        print(f"错误: {res['message']}", file=sys.stderr)
        return 1
    except (FileNotFoundError, ValueError) as e:
        print(f"错误: {e}", file=sys.stderr)
        return 1
    except Exception as e:
        print(f"未知错误: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    sys.exit(main())
