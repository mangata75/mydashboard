#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""阶段四:三层交叉验证 — 读回 Excel 程序化校验"""
import re, sys
import openpyxl

XLSX = "/root/.openclaw/workspace/testcase-generator-output/发券接口测试用例_1.0.61.xlsx"
EXPECT_HEADERS = ["用例编号","优先级","测试类型","模块","场景","测试点","操作步骤","预期结果","测试结果","用例生成依据","图像来源","截图"]
ALL_RULES = [f"BR{i}" for i in range(1,11)] + [f"PR{i}" for i in range(1,5)] + [f"CR{i}" for i in range(1,10)]
MODULES = ["参数校验","发券主流程","幂等","配额-门店","响应处理"]

wb = openpyxl.load_workbook(XLSX)
ws = wb.active
ok = True
report = []

def check(name, cond, detail=""):
    global ok
    report.append(f"{'✅' if cond else '❌'} {name}" + (f" — {detail}" if detail else ""))
    if not cond: ok = False

# 1. 表头 12 列
headers = [ws.cell(row=1, column=c).value for c in range(1, 13)]
check("表头 12 列完整", headers == EXPECT_HEADERS, str(headers))

# 2. 扫描数据行(跳过表头与模块分隔行)
cases = []
module_rows = 0
row = 2
while ws.cell(row=row, column=1).value:
    v1 = ws.cell(row=row, column=1).value
    if isinstance(v1, str) and v1.startswith("【"):
        module_rows += 1
        row += 1
        continue
    cases.append([ws.cell(row=row, column=c).value for c in range(1, 13)])
    row += 1

check("模块分隔行 = 6", module_rows == 6, f"实际 {module_rows}")
check("用例总数 = 43", len(cases) == 43, f"实际 {len(cases)}")

# 3. 编号完整无重复(模块分组行序非递增,按集合校验)
ids = [c[0] for c in cases]
expect_ids = [f"TC-{i:03d}" for i in range(1, 44)]
check("用例编号完整无重复 TC-001~043", sorted(ids) == expect_ids, f"缺/重: {set(expect_ids) ^ set(ids)}" if sorted(ids) != expect_ids else "")

# 4. 必填列非空
for idx in [3,4,5,6,7,8,10]:
    empty = [c[0] for c in cases if not c[idx-1]]
    check(f"第{idx}列(必填)无空值", not empty, f"空值: {empty}" if empty else "")

# 5. 优先级分布
from collections import Counter
pri = Counter(c[1] for c in cases)
total = len(cases)
pct = {p: round(pri[p]/total*100,1) for p in ["P0","P1","P2","P3"]}
check("P0 占比 10~15%", 10 <= pct["P0"] <= 15, f"{pct['P0']}% ({pri['P0']}条)")
check("P1 占比 30~40%", 30 <= pct["P1"] <= 40, f"{pct['P1']}% ({pri['P1']}条)")
check("P2 占比 30~40%", 30 <= pct["P2"] <= 40, f"{pct['P2']}% ({pri['P2']}条)")
check("P3 占比 10~20%", 10 <= pct["P3"] <= 20, f"{pct['P3']}% ({pri['P3']}条)")

# 6. 测试类型合规(七维度)
VALID_TYPES = {"功能","异常","边界","集成","性能","安全","端到端"}
types = Counter(c[2] for c in cases)
bad_types = [t for t in types if t not in VALID_TYPES]
check("测试类型均为七维度合规值", not bad_types, f"非法类型: {bad_types}" if bad_types else str(dict(types)))

# 7. 第一层:规则→用例 100% 覆盖
covered = set()
for c in cases:
    basis = c[9] or ""
    for m in re.findall(r"(?:BR|PR|CR)\d+", basis):
        covered.add(m)
missing_rules = [r for r in ALL_RULES if r not in covered]
check("第一层:规则→用例 100% 覆盖", not missing_rules, f"未覆盖规则: {missing_rules}" if missing_rules else f"{len(covered)}/{len(ALL_RULES)}")

# 8. 第二层:用例→规则 0 孤立(每条有依据)
orphan = [c[0] for c in cases if not re.search(r"(BR|PR|CR)\d+", c[9] or "")]
check("第二层:用例→规则 0 孤立", not orphan, f"孤立用例: {orphan}" if orphan else "")

# 9. 第三层:标准/风险→用例(Top5 风险关键词)
risk_map = {"幂等": ["TC-020","TC-023","TC-041"], "部分失败": ["TC-016","TC-017"], "上限/去重": ["TC-014","TC-034","TC-032"], "配额/门店": ["TC-024","TC-025","TC-026","TC-027","TC-028"], "拦截码": ["TC-017"]}
for risk, tcs in risk_map.items():
    miss = [t for t in tcs if t not in ids]
    check(f"第三层:风险[{risk}]有对应用例", not miss, f"缺失: {miss}" if miss else "")

# 10. 换行符 chr(10) 检查(操作步骤/预期结果多行)
has_crlf = any("\n" in (c[6] or "") or "\n" in (c[7] or "") for c in cases)
check("多行字段使用换行符(非\\n字面量)", has_crlf, "操作步骤/预期结果含真实换行" if has_crlf else "无多行字段")

print("\n".join(report))
print(f"\n===== 三层交叉验证 {'通过 ✅' if ok else '存在失败 ❌'} =====")
sys.exit(0 if ok else 1)
