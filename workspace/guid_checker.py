#!/usr/bin/env python3
"""
GUID 包含性检查工具 - PyCharm 友好版

比较两个 Excel 文件（均为单列 guid），确认第二个文件的数据是否全部包含在第一个文件中。
如不包含，列出缺失的 GUID。

运行方式：直接运行，按提示输入文件路径即可。
"""

import sys
import os

try:
    import openpyxl
except ImportError:
    print("❌ 缺少依赖: openpyxl")
    print("请在 PyCharm 终端运行: pip install openpyxl")
    sys.exit(1)


def clean_path(raw: str) -> str:
    """清理输入路径：去除引号、首尾空格、标准化"""
    p = raw.strip().strip('"').strip("'").strip()
    # 如果路径有引号包裹，去掉引号
    while p.startswith('"') or p.startswith("'"):
        p = p[1:]
    while p.endswith('"') or p.endswith("'"):
        p = p[:-1]
    p = p.strip()
    return os.path.normpath(p)


def read_guids(filepath: str, label: str) -> set:
    """读取 Excel 文件中的 guid 列（A列），返回小写集合"""
    print(f"  正在读取: {filepath}")

    if not os.path.exists(filepath):
        # 调试信息：显示当前工作目录和附近文件
        cwd = os.getcwd()
        parent = os.path.dirname(filepath) or "."
        basename = os.path.basename(filepath)
        print(f"\n  🔍 调试信息：")
        print(f"     当前工作目录: {cwd}")
        print(f"     文件所在目录: {os.path.abspath(parent)}")
        print(f"     文件名: {basename}")
        if os.path.exists(parent):
            print(f"     目录下的 .xlsx 文件:")
            for f in os.listdir(parent):
                if f.endswith(".xlsx") or f.endswith(".xls"):
                    print(f"       - {f}")
        raise FileNotFoundError(f"文件不存在: {filepath}")

    wb = openpyxl.load_workbook(filepath, read_only=True, data_only=True)
    ws = wb.active

    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        raise ValueError(f"文件 {filepath} 为空")

    header = str(rows[0][0]).strip().lower() if rows[0][0] else ""
    if header != "guid":
        print(f"⚠️ 文件 {filepath} 第一列表头为 '{header}'，期望 'guid'，继续处理...")

    guids = set()
    total = 0
    empty = 0
    for row in rows[1:]:
        total += 1
        val = row[0]
        if val is None or str(val).strip() == "":
            empty += 1
            continue
        guids.add(str(val).strip().lower())

    wb.close()

    print(f"\n📄 [{label}] {os.path.basename(filepath)}")
    print(f"  总行数（含表头）: {len(rows)}")
    print(f"  数据行数: {total}")
    print(f"  有效 GUID 数: {len(guids)}")
    print(f"  空值/无效行数: {empty}")
    return guids


def main():
    print("=" * 60)
    print("  🔍 GUID 包含性检查工具")
    print("=" * 60)

    # 交互式输入文件路径
    if len(sys.argv) == 3:
        file1 = clean_path(sys.argv[1])
        file2 = clean_path(sys.argv[2])
    else:
        print("\n请输入文件路径（支持绝对路径和相对路径）")
        print("-" * 40)
        file1 = clean_path(input("📁 基准文件路径（文件1）: "))
        file2 = clean_path(input("📁 待检查文件路径（文件2）: "))

        if not file1 or not file2:
            print("\n❌ 两个文件路径都不能为空")
            sys.exit(1)

    print()
    print("-" * 60)

    try:
        set1 = read_guids(file1, "文件1（基准）")
        set2 = read_guids(file2, "文件2（待检查）")
    except FileNotFoundError as e:
        print(f"\n❌ 找不到文件，请检查路径是否正确。")
        print(f"   提示：如果路径是复制来的，确保没有多余空格或换行符。")
        print(f"   也可以试试把文件拖到 PyCharm 的项目目录下，直接用文件名。")
        sys.exit(1)
    except ValueError as e:
        print(f"\n❌ {e}")
        sys.exit(1)

    print()
    print("=" * 60)

    missing = set2 - set1

    if not missing:
        print(f"\n✅ 全部包含！文件2中的 {len(set2)} 个 GUID 全部在文件1中。")
        sys.exit(0)
    else:
        print(f"\n❌ 不包含！文件2中有 {len(missing)} 个 GUID 不在文件1中：\n")
        for i, guid in enumerate(sorted(missing), 1):
            print(f"  {i:>4}. {guid}")
        print()
        print(f"📊 统计：")
        print(f"  文件1（基准）  : {len(set1)} 个 GUID")
        print(f"  文件2（待检查）: {len(set2)} 个 GUID")
        print(f"  共同包含       : {len(set2 - missing)} 个")
        print(f"  缺失           : {len(missing)} 个")
        sys.exit(1)


if __name__ == "__main__":
    main()