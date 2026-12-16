#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成整合版测试用例 Excel：抖音预查询接口(50条) + 对外查询接口(42条)
testcase-generator v1.2.0 · 阶段三 · 2026-10-12
用户定制：对外查询省略参数缺失类用例，重点补充数据类型/业务数据有效性"""
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

DOUYIN_XLSX = "/root/.openclaw/workspace/testcase-generator-output/douyin/抖音预查询接口测试用例_20261012.xlsx"
OUT = "/root/.openclaw/workspace/testcase-generator-output/douyin/对外查询+抖音预查询接口测试用例_20261012.xlsx"

HEADERS = ["用例编号", "优先级", "测试类型", "模块", "场景", "测试点", "操作步骤", "预期结果", "测试结果", "用例生成依据", "图像来源", "截图"]

PRI_FILL = {
    "P0": PatternFill("solid", fgColor="FFC7CE"),
    "P1": PatternFill("solid", fgColor="FFEB9C"),
    "P2": PatternFill("solid", fgColor="C6EFCE"),
    "P3": PatternFill("solid", fgColor="D9D9D9"),
}
HEADER_FILL = PatternFill("solid", fgColor="4472C4")
MODULE_FILL = PatternFill("solid", fgColor="DDEBF7")
HEADER_FONT = Font(bold=True, color="FFFFFF", size=11)
MODULE_FONT = Font(bold=True, size=11)
THIN = Border(*[Side(style="thin", color="BFBFBF")] * 4)
WRAP = Alignment(wrap_text=True, vertical="top")

# ============================================================
# 对外查询接口用例 (用户定制：省略参数缺失，补数据类型/业务有效性)
# ============================================================
CASES_DW = [
# ---- 模块1: 参数-数据类型有效性 ----
("DW-001","P1","异常","参数-数据类型","mobile传number类型","mobile 传数字而非字符串",
 "1.构造 {\"mobile\":13013013013} (number 类型)\n2.发起 POST /coupon/outerSrv/thridPartyCouponList\n3.记录响应",
 "按类型校验处理:拒绝(code≠200)或自动转字符串查询(记录实测);无500/堆栈泄漏",
 "BR1,CR1,CR2,PR1"),
("DW-002","P1","异常","参数-数据类型","mobile传数组","mobile 传数组类型",
 "1.构造 {\"mobile\":[\"13013013013\"]} 的请求体\n2.发起请求\n3.记录响应",
 "被拒绝,code≠200(如00201),msg 提示 mobile 类型不合法;无500",
 "BR1,CR2"),
("DW-003","P2","异常","参数-数据类型","mobile传布尔值","mobile 传 true/false",
 "1.构造 {\"mobile\":true} 与 {\"mobile\":false} 的请求体\n2.逐一发起请求\n3.记录响应",
 "被拒绝,code≠200,msg 提示类型不合法;不误查为真实手机号",
 "BR1,CR2"),
("DW-004","P2","异常","参数-数据类型","mobile传对象","mobile 传 JSON 对象",
 "1.构造 {\"mobile\":{\"phone\":\"13013013013\"}} 的请求体\n2.发起请求\n3.记录响应",
 "被拒绝,code≠200,msg 提示 mobile 应为字符串;无500/堆栈泄漏",
 "BR1,CR2"),
("DW-005","P1","异常","参数-数据类型","请求体为JSON数组","根节点为数组",
 "1.构造 [{\"mobile\":\"13013013013\"}] 的请求体\n2.发起请求\n3.记录响应",
 "被拒绝,code≠200,msg 提示请求体格式错误;无500",
 "BR1,CR1,PR1"),
("DW-006","P2","异常","参数-数据类型","mobile含转义字符","mobile 带引号/换行转义",
 "1.构造 {\"mobile\":\"13013013013\\\"\"} 或含 \\n 的请求体\n2.发起请求\n3.记录响应",
 "正常拒绝或转义处理;无注入执行/无500/无异常堆栈",
 "CR1,CR2"),
("DW-007","P2","异常","参数-数据类型","mobile数字字面量","JSON 数字/科学计数形式",
 "1.构造 {\"mobile\":13013013013} 与 {\"mobile\":1.3e10} 等数字形式\n2.发起请求\n3.记录响应",
 "类型校验兜底:拒绝或按字符串处理,不产生异常;无500",
 "CR1,CR2"),
# ---- 模块2: 参数-业务数据有效性 ----
("DW-008","P1","异常","参数-业务有效性","mobile位数不足","10位手机号",
 "1.构造 mobile=\"1301301301\"(10位)\n2.发起请求\n3.记录响应",
 "被拒绝,code≠200(如00201),msg 提示手机号格式错误",
 "CR1,CR3"),
("DW-009","P1","异常","参数-业务有效性","mobile位数超长","12位及以上手机号",
 "1.构造 mobile=\"130130130131\"(12位) 与 20位数字\n2.发起请求\n3.记录响应",
 "被拒绝,code≠200,msg 提示手机号格式错误",
 "CR1,CR3"),
("DW-010","P1","异常","参数-业务有效性","mobile含字母/特殊字符","mobile 含 abc 或 - 等",
 "1.构造 mobile=\"130a3013013\"、\"130-1301-301\" 等\n2.发起请求\n3.记录响应",
 "被拒绝,code≠200,msg 提示手机号格式错误;无500",
 "CR1,CR3"),
("DW-011","P2","异常","参数-业务有效性","mobile号段非法","非运营商号段(如 200 开头)",
 "1.构造 mobile=\"20013013013\"、\"00013013013\"\n2.发起请求\n3.记录响应",
 "被拒绝或按无效用户处理(code≠200 或返回空列表,实测校准);无500",
 "CR1,CR3,G2(推断),PR1"),
("DW-012","P0","功能","参数-业务有效性","合法手机号边界","11位且1开头手机号",
 "1.构造 mobile=\"13013013013\" 的合法请求\n2.发起请求\n3.记录响应",
 "正常进入查询流程,返回该手机号名下券列表",
 "BR1,BR2,CR1"),
("DW-013","P2","功能","参数-业务有效性","虚拟号段","1069/虚拟号段手机号",
 "1.构造 mobile=\"10690123456\" 等虚拟/特殊号段\n2.发起请求\n3.记录实际行为",
 "记录实际行为(正常查询空/拒绝),不设硬断言;用于补充规范",
 "CR1,G2(记录)"),
# ---- 模块3: 查询主流程 ----
("DW-014","P0","功能","查询主流程","正路径-用户多张券","查询名下多张券",
 "1.构造合法 mobile(后台预置多张券)\n2.发起请求\n3.校验响应",
 "code=200,msg=\"\",data.couponList 返回该用户全部券;responseToken 非空",
 "BR2,BR4,PR2,PR3"),
("DW-015","P0","功能","查询主流程","无券用户","名下无任何券",
 "1.构造合法 mobile(后台无券用户)\n2.发起请求\n3.校验响应",
 "code=200,data.couponList 为空列表[];不报错;不返回他用户券",
 "BR4,PR4,BR2,BR3"),
("DW-016","P0","功能","查询主流程","单张券","名下仅一张券",
 "1.构造 mobile 名下预置 1 张券\n2.发起请求\n3.校验响应",
 "code=200,couponList 恰含 1 条,字段完整",
 "BR2,BR4"),
("DW-017","P0","功能","查询主流程","券字段完整合规","每张券字段齐全",
 "1.构造含多张券的用户请求\n2.校验每张券字段",
 "每张券含 couponCode/voucherAmount/status/availableStartTime/expireTime,均非空且类型合规",
 "BR2,PR2,CR4,CR5"),
("DW-018","P2","功能","查询主流程","responseToken唯一性","每次调用token唯一",
 "1.同一用户先后发起2次查询\n2.比对两次 responseToken",
 "两次 responseToken 均非空且互不相同",
 "PR3"),
("DW-019","P2","功能","查询主流程","code=200 msg为空","成功时 msg 语义",
 "1.正常发起查询\n2.校验 msg 字段",
 "code=200 时 msg=\"\"",
 "BR4"),
("DW-020","P2","功能","查询主流程","多券返回顺序","券列表顺序规则",
 "1.构造用户名下多张不同券\n2.发起请求\n3.记录 couponList 顺序",
 "按既定排序规则返回(创建时间/券code等,实测校准);顺序稳定可复现",
 "BR2,G3(记录)"),
# ---- 模块4: 券状态与字段有效性 ----
("DW-021","P1","功能","券状态字段","INIT待使用","券状态=待使用",
 "1.构造用户名下含 INIT 券\n2.发起请求\n3.校验 status 字段",
 "status=\"INIT\",正确映射为待使用语义;不影响其他字段",
 "BR6,PR2"),
("DW-022","P1","功能","券状态字段","FREEZE已冻结","券状态=已冻结",
 "1.构造用户名下含 FREEZE 券\n2.发起请求\n3.校验 status 字段",
 "status=\"FREEZE\",正确映射;仍返回该券(非过滤)",
 "BR6,PR2"),
("DW-023","P1","功能","券状态字段","USED已核销","券状态=已核销",
 "1.构造用户名下含 USED 券\n2.发起请求\n3.校验 status 字段",
 "status=\"USED\",正确映射;已核销券仍出现在列表中",
 "BR6,PR2"),
("DW-024","P2","功能","券状态字段","CNCL已失效","券状态=已失效",
 "1.构造用户名下含 CNCL 券\n2.发起请求\n3.校验 status 字段",
 "status=\"CNCL\",正确映射",
 "BR6,PR2"),
("DW-025","P2","功能","券状态字段","REFUND已退款","券状态=已退款",
 "1.构造用户名下含 REFUND 券\n2.发起请求\n3.校验 status 字段",
 "status=\"REFUND\",正确映射",
 "BR6,PR2"),
("DW-026","P1","功能","券状态字段","多状态混合","列表含多种状态券",
 "1.构造用户名下含 INIT/FREEZE/USED/CNCL/REFUND 混合券\n2.发起请求\n3.逐张校验",
 "每张券 status 与后台实际状态一一对应;无错位/无丢失",
 "BR6,PR2"),
("DW-027","P1","功能","券状态字段","voucherAmount单位分","奖励价值单位正确",
 "1.构造已知金额(如2元=200分)的券\n2.发起请求\n3.校验 voucherAmount",
 "voucherAmount=200(int),单位为分,数值与后台一致",
 "BR5,CR5"),
("DW-028","P2","边界","券状态字段","voucherAmount=0","0分奖励券",
 "1.构造 voucherAmount=0 的券\n2.发起请求\n3.校验字段",
 "返回 0(int),正确透传,不报错;类型仍为整数",
 "BR5,CR5"),
("DW-029","P1","功能","券状态字段","时间格式合规","可用/过期时间格式",
 "1.构造已知时间券\n2.发起请求\n3.校验 availableStartTime/expireTime",
 "两字段格式均为 yyyy-MM-dd HH:mm:ss,与后台一致",
 "BR7,CR4"),
("DW-030","P3","边界","券状态字段","可用=过期时间边界","availableStartTime=expireTime",
 "1.构造起止时间相同的券\n2.发起请求\n3.校验字段与后续可用性",
 "字段正确返回,不报错;该券实际不可用性由领券/核销链路决定(不在此接口断言)",
 "BR7,CR4"),
("DW-031","P3","功能","券状态字段","券code唯一性","多券 code 互异",
 "1.构造用户名下多张券\n2.校验各券 couponCode",
 "各券 couponCode 互不相同(同一券不重复返回)",
 "BR2,PR2"),
# ---- 模块5: 异常/边界 ----
("DW-032","P2","边界","异常边界","大券列表(100+)","券数量超百张响应",
 "1.构造用户名下 100+ 张券(多状态)\n2.发起请求\n3.记录响应与耗时",
 "全部券完整返回(或按分页约定,实测校准);无截断/无500;耗时合理",
 "BR2,PR4"),
("DW-033","P3","边界","异常边界","券列表恰1条","最小列表边界",
 "1.构造名下仅 1 张券\n2.发起请求\n3.校验响应结构",
 "couponList 恰含 1 条,结构与多券一致",
 "BR2"),
("DW-034","P3","异常","异常边界","依赖服务不可用","券查询依赖异常",
 "1.模拟券存储/会员服务不可用\n2.发起请求\n3.记录响应",
 "返回可识别错误码(code≠200,msg 明确),无500/堆栈泄漏;不返回脏数据",
 "PR5,R2(推断)"),
("DW-035","P3","异常","异常边界","服务超时","查询超时兜底",
 "1.模拟后端超时\n2.发起请求\n3.记录响应",
 "返回可识别错误或超时提示,不 hang;无500",
 "PR5,R2(推断)"),
# ---- 模块6: 性能 ----
("DW-036","P2","性能","性能","大券列表响应时间","百张券耗时基线",
 "1.构造 100+ 券用户请求\n2.记录耗时\n3.重复5次取 P95",
 "P95 在约定基线内(阈值待环境校准);无超时",
 "BR2"),
("DW-037","P3","性能","性能","并发查询压测","多用户并发查询",
 "1.以 N(如50)并发用户同时查询\n2.等待返回\n3.统计成功率",
 "全部成功或按限流策略拒绝;无500/无雪崩",
 "PR5"),
# ---- 模块7: 安全 ----
("DW-038","P1","安全","安全","mobile注入攻击","SQL/脚本注入",
 "1.对 mobile 注入 SQL 片段/脚本(如 ' OR 1=1--、<script>)\n2.发起请求\n3.校验响应",
 "无注入执行/无越权返回他人券;正常拒绝或转义;无堆栈泄漏",
 "CR1,CR3"),
("DW-039","P2","安全","安全","日志脱敏","mobile 是否脱敏",
 "1.正常发起查询\n2.检查应用日志",
 "日志中 mobile 脱敏或部分掩码,不泄露完整手机号",
 "CR1"),
("DW-040","P3","安全","安全","券code越权探查","用他人手机号查券",
 "1.用手机号B查询(非本人授权场景)\n2.核对返回券归属",
 "仅返回该手机号名下券;无跨用户数据泄露;权限模型符合预期(实测校准)",
 "BR2,R1"),
# ---- 模块8: 端到端 ----
("DW-041","P2","端到端","端到端","查询到核销闭环","查到的券可核销",
 "1.查询到 INIT 券\n2.对 INIT 券发起核销\n3.复核券状态变为 USED",
 "查询返回的 INIT 券可正常核销;核销后再次查询该券 status=USED;链路一致",
 "BR2,BR6"),
("DW-042","P3","端到端","端到端","对外查询与预查询联动","券列表与预查询判定一致",
 "1.对外查询某用户券列表\n2.抖音预查询同一用户活动可领状态\n3.比对两链路",
 "两接口数据同源一致(券/活动归属正确);无错配",
 "BR2,BR4"),
]

wb = openpyxl.Workbook()

def write_sheet(ws, title, cases, module_order):
    ws.title = title
    # 表头
    for c, h in enumerate(HEADERS, 1):
        cell = ws.cell(row=1, column=c, value=h)
        cell.font = HEADER_FONT
        cell.fill = HEADER_FILL
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = THIN
    # 模块排序
    sorted_cases = sorted(cases, key=lambda c: (module_order.index(c[3]), c[0]))
    row = 2
    current_module = None
    for case in sorted_cases:
        cid, pri, typ, mod, scene, point, steps, expect, basis = case
        if mod != current_module:
            ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=12)
            mcell = ws.cell(row=row, column=1, value=f"【{mod}】")
            mcell.font = MODULE_FONT
            mcell.fill = MODULE_FILL
            mcell.alignment = Alignment(horizontal="left", vertical="center")
            for c in range(1, 13):
                ws.cell(row=row, column=c).border = THIN
                ws.cell(row=row, column=c).fill = MODULE_FILL
            row += 1
            current_module = mod
        vals = [cid, pri, typ, mod, scene, point, steps, expect, "", basis, "", ""]
        for c, v in enumerate(vals, 1):
            cell = ws.cell(row=row, column=c, value=v)
            cell.alignment = WRAP
            cell.border = THIN
        ws.cell(row=row, column=2).fill = PRI_FILL.get(pri, PatternFill())
        row += 1

# ============ Sheet1: 抖音预查询接口（保留原有50条） ============
wb_douyin = openpyxl.load_workbook(DOUYIN_XLSX)
ws_src = wb_douyin.active
ws1 = wb.active
ws1.title = "抖音预查询接口"
for r in ws_src.iter_rows(min_row=1, max_row=ws_src.max_row, max_col=12):
    for cell in r:
        nc = ws1.cell(row=cell.row, column=cell.column, value=cell.value)
        if cell.has_style:
            nc.font = Font(name=cell.font.name, size=cell.font.size, bold=cell.font.bold, color=cell.font.color)
            nc.alignment = Alignment(wrap_text=cell.alignment.wrap_text, vertical=cell.alignment.vertical, horizontal=cell.alignment.horizontal)
            nc.border = Border(*[Side(style="thin", color="BFBFBF")] * 4)
            if cell.fill and cell.fill.fgColor and cell.fill.fgColor.rgb not in (None, "00000000"):
                try:
                    nc.fill = PatternFill("solid", fgColor=cell.fill.fgColor.rgb)
                except Exception:
                    pass

# ============ Sheet2: 对外查询接口（42条） ============
ws2 = wb.create_sheet()
DW_MODULE_ORDER = ["参数-数据类型", "参数-业务有效性", "查询主流程", "券状态字段", "异常边界", "性能", "安全", "端到端"]
write_sheet(ws2, "对外查询接口", CASES_DW, DW_MODULE_ORDER)

# 列宽（两个sheet统一）
widths = [10, 8, 10, 14, 22, 26, 46, 46, 10, 18, 10, 10]
for ws in (ws1, ws2):
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "A2"

wb.save(OUT)
print(f"OK saved: {OUT}")
from collections import Counter
print("抖音Sheet 用例数:", ws1.max_row - 1 - sum(1 for r in range(2, ws1.max_row+1) if str(ws1.cell(row=r, column=1).value or '').startswith('【')))
print("对外Sheet 用例数:", len(CASES_DW))
print("对外优先级分布:", dict(Counter(c[1] for c in CASES_DW)))
print("对外类型分布:", dict(Counter(c[2] for c in CASES_DW)))
