#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""阶段四:三层交叉验证 — 整合版(抖音预查询50 + 对外查询42)"""
import re, sys
import openpyxl
from collections import Counter

XLSX = "/root/.openclaw/workspace/testcase-generator-output/douyin/对外查询+抖音预查询接口测试用例_20261012.xlsx"
EXPECT_HEADERS = ["用例编号","优先级","测试类型","模块","场景","测试点","操作步骤","预期结果","测试结果","用例生成依据","图像来源","截图"]
ALL_RULES_DW = [f"BR{i}" for i in range(1,8)] + [f"PR{i}" for i in range(1,6)] + [f"CR{i}" for i in range(1,6)]
DW_MODULES = ["参数-数据类型","参数-业务有效性","查询主流程","券状态字段","异常边界","性能","安全","端到端"]

wb = openpyxl.load_workbook(XLSX)
ok = True
report = []

def check(name, cond, detail=""):
    global ok
    report.append(f"{'✅' if cond else '❌'} {name}" + (f" — {detail}" if detail else ""))
    if not cond: ok = False

# ============ Sheet1: 抖音预查询(已有验证, 抽查) ============
ws1 = wb["抖音预查询接口"]
h1 = [ws1.cell(row=1, column=c).value for c in range(1,13)]
check("[抖音]表头12列", h1 == EXPECT_HEADERS)
rows1 = 0
r = 2
while ws1.cell(row=r, column=1).value:
    if not str(ws1.cell(row=r, column=1).value).startswith("【"):
        rows1 += 1
    r += 1
check("[抖音]用例数=53", rows1 == 53, f"实际 {rows1}")

# 抖音 Sheet 过滤/补充确认
dy_ids = [ws1.cell(row=r, column=1).value for r in range(2, ws1.max_row+1) if not str(ws1.cell(row=r, column=1).value or '').startswith("【")]
removed_ok = not any(x in dy_ids for x in ["TC-001","TC-002","TC-003","TC-008","TC-041"])
check("[抖音]参数缺失类已过滤", removed_ok, f"仍存在: {[x for x in ['TC-001','TC-002','TC-003','TC-008','TC-041'] if x in dy_ids]}")
added_ok = all(x in dy_ids for x in ["TC-052","TC-053","TC-054","TC-055","TC-056","TC-057","TC-058","TC-059"])
check("[抖音]业务有效性已补充", added_ok, f"缺: {[x for x in ['TC-052','TC-053','TC-054','TC-055','TC-056','TC-057','TC-058','TC-059'] if x not in dy_ids]}")

# ============ Sheet2: 对外查询(全量验证) ============
ws2 = wb["对外查询接口"]
h2 = [ws2.cell(row=1, column=c).value for c in range(1,13)]
check("[对外]表头12列", h2 == EXPECT_HEADERS)

cases = []
module_rows = 0
row = 2
while ws2.cell(row=row, column=1).value:
    v1 = ws2.cell(row=row, column=1).value
    if isinstance(v1, str) and v1.startswith("【"):
        module_rows += 1
        row += 1
        continue
    cases.append([ws2.cell(row=row, column=c).value for c in range(1, 13)])
    row += 1

check("[对外]模块分隔行=8", module_rows == 8, f"实际 {module_rows}")
check("[对外]用例总数=42", len(cases) == 42, f"实际 {len(cases)}")

ids = [c[0] for c in cases]
check("[对外]编号无重复", len(ids) == len(set(ids)), f"重复: {[x for x in ids if ids.count(x)>1]}")
dw_ids = [f"DW-{i:03d}" for i in range(1, 43)]
check("[对外]编号完整 DW-001~042", sorted(ids) == sorted(dw_ids), f"缺/重: {set(dw_ids)^set(ids)}" if sorted(ids) != sorted(dw_ids) else "")

# 必填列非空
for idx in [3,4,5,6,7,8,10]:
    empty = [c[0] for c in cases if not c[idx-1]]
    check(f"[对外]第{idx}列无空值", not empty, f"空: {empty}" if empty else "")

# 优先级分布
pri = Counter(c[1] for c in cases)
total = len(cases)
pct = {p: round(pri[p]/total*100,1) for p in ["P0","P1","P2","P3"]}
check("[对外]P0 10~15%", 10 <= pct["P0"] <= 15, f"{pct['P0']}% ({pri['P0']}条)")
check("[对外]P1 30~40%", 30 <= pct["P1"] <= 40, f"{pct['P1']}% ({pri['P1']}条)")
check("[对外]P2 30~40%", 30 <= pct["P2"] <= 40, f"{pct['P2']}% ({pri['P2']}条)")
check("[对外]P3 10~20%", 10 <= pct["P3"] <= 20, f"{pct['P3']}% ({pri['P3']}条)")

# 测试类型合规
VALID_TYPES = {"功能","异常","边界","集成","性能","安全","端到端"}
types = Counter(c[2] for c in cases)
bad_types = [t for t in types if t not in VALID_TYPES]
check("[对外]七维度合规", not bad_types, f"非法: {bad_types}" if bad_types else str(dict(types)))

# 第一层:规则→用例 100% 覆盖
covered = set()
for c in cases:
    basis = c[9] or ""
    for m in re.findall(r"(?:BR|PR|CR)\d+", basis):
        covered.add(m)
missing_rules = [r for r in ALL_RULES_DW if r not in covered]
check("[对外]第一层:规则100%覆盖", not missing_rules, f"未覆盖: {missing_rules}" if missing_rules else f"{len(covered)}/{len(ALL_RULES_DW)}")

# 第二层:0 孤立
orphan = [c[0] for c in cases if not re.search(r"(BR|PR|CR)\d+", c[9] or "")]
check("[对外]第二层:0孤立", not orphan, f"孤立: {orphan}" if orphan else "")

# 第三层:风险关键词
risk_map = {"类型/注入": ["DW-001","DW-002","DW-003","DW-038"], "状态映射": ["DW-021","DW-022","DW-023","DW-026"], "金额/时间": ["DW-027","DW-028","DW-029","DW-030"], "数据隔离": ["DW-015","DW-040"], "端到端": ["DW-041","DW-042"]}
for risk, tcs in risk_map.items():
    miss = [t for t in tcs if t not in ids]
    check(f"[对外]风险[{risk}]有对应", not miss, f"缺失: {miss}" if miss else "")

# 省略参数缺失校验: 确认无"缺失/必填缺失"类用例
missing_terms = ["缺失", "必填校验", "删除.*字段", "缺.*参数"]
found_missing = [c[0] for c in cases if any(re.search(t, c[4] or "") or re.search(t, c[5] or "") for t in missing_terms)]
check("[对外]已省略参数缺失类用例", not found_missing, f"发现疑似缺失类: {found_missing}" if found_missing else "无参数缺失类用例(符合用户定制)")

# 数据类型+业务有效性覆盖确认
type_cases = [c[0] for c in cases if c[3] in ("参数-数据类型","参数-业务有效性")]
check("[对外]数据类型+业务有效性用例充足", len(type_cases) >= 12, f"{len(type_cases)}条")

# 换行符
has_crlf = any("\n" in (c[6] or "") or "\n" in (c[7] or "") for c in cases)
check("[对外]多行字段用换行符", has_crlf)

print("\n".join(report))
print(f"\n===== 整合版三层交叉验证 {'通过 ✅' if ok else '存在失败 ❌'} =====")
sys.exit(0 if ok else 1)
