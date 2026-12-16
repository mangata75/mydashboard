#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成发券接口测试用例 Excel(testcase-generator v1.2.0 · 阶段三)"""
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

OUT = "/root/.openclaw/workspace/testcase-generator-output/发券接口测试用例_1.0.61.xlsx"

HEADERS = ["用例编号", "优先级", "测试类型", "模块", "场景", "测试点", "操作步骤", "预期结果", "测试结果", "用例生成依据", "图像来源", "截图"]

# 优先级配色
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

# 用例数据: (编号, 优先级, 类型, 模块, 场景, 测试点, 操作步骤, 预期结果, 依据)
CASES = [
("TC-001","P0","异常","参数校验","必填校验-全部缺失","全必填字段缺失时返回统一错误码",
 "1.构造请求体:{}仅含必填结构但不含任何字段\n2.以合法 Content-Type 发起 POST /rtcoupon/receive/userReceiveCouponByGamePartner\n3.记录响应",
 "code≠200(如00201),msg 提示必填参数 xxx 不能为空,body=null;无500/堆栈泄漏",
 "CR1,CR2,CR3,CR4"),
("TC-002","P1","异常","参数校验","必填校验-memGuid缺失","仅缺 memGuid",
 "1.构造合法请求体,删除 memGuid\n2.发起请求\n3.记录响应",
 "code=00201,msg 含 memGuid 必填提示,body=null",
 "CR1"),
("TC-003","P1","异常","参数校验","必填校验-cardId缺失","仅缺 cardId",
 "1.构造合法请求体,删除 cardId\n2.发起请求\n3.记录响应",
 "code=00201,msg 含 cardId 必填提示,body=null",
 "CR2"),
("TC-004","P2","异常","参数校验","必填校验-appType缺失","仅缺 appType",
 "1.构造合法请求体,删除 appType\n2.发起请求\n3.记录响应",
 "code=00201,msg 含 appType 必填提示,body=null",
 "CR3"),
("TC-005","P1","异常","参数校验","必填校验-couponInfos缺失","仅缺 couponInfos",
 "1.构造合法请求体,删除 couponInfos\n2.发起请求\n3.记录响应",
 "code=00201,msg 含 couponInfos 必填提示,body=null",
 "CR4"),
("TC-006","P1","异常","参数校验","appType非法值","appType 取值不在枚举 1/3",
 "1.分别构造 appType=\"2\"、\"0\"、\"abc\" 的请求体\n2.逐一发起请求\n3.记录响应",
 "全部被拒绝,code≠200,msg 提示枚举不合法;body=null",
 "CR3"),
("TC-007","P2","功能","参数校验","appType枚举边界","appType=1(大润发)与3(小程序)均可用",
 "1.构造 appType=\"1\" 的合法请求\n2.构造 appType=\"3\" 的合法请求\n3.分别发起并记录",
 "两者均正常进入发券流程,响应结构符合出参规范(code=200时逐券判定)",
 "CR3"),
("TC-008","P1","异常","参数校验","couponInfos内couponId缺失","活动对象缺 couponId",
 "1.构造 couponInfos[0] 缺 couponId 的请求体\n2.发起请求\n3.记录响应",
 "code=00201,msg 含 couponId 必填提示,body=null",
 "CR6"),
("TC-009","P1","异常","参数校验","couponInfos内idempotentId缺失","活动对象缺 idempotentId",
 "1.构造 couponInfos[0] 缺 idempotentId 的请求体\n2.发起请求\n3.记录响应",
 "code=00201,msg 含 idempotentId 必填提示,body=null",
 "CR7"),
("TC-010","P1","边界","参数校验","idempotentId=29位(上限)","幂等字段长度恰为29位",
 "1.构造 idempotentId 为 29 个字符(如29个A)的合法请求\n2.发起请求\n3.记录响应",
 "正常处理,不被长度校验拒绝",
 "CR7"),
("TC-011","P1","边界","参数校验","idempotentId=30位(超限)","幂等字段长度超29位",
 "1.构造 idempotentId 为 30 个字符的请求体\n2.发起请求\n3.记录响应",
 "被拒绝,code≠200,msg 提示幂等字段超长",
 "CR7"),
("TC-012","P2","异常","参数校验","idempotentId空串","幂等字段为空字符串",
 "1.构造 idempotentId=\"\" 的请求体\n2.发起请求\n3.记录响应",
 "被拒绝(视为必填缺失),code=00201,body=null",
 "CR7"),
("TC-013","P0","功能","发券主流程","正路径-单券发券成功","无门槛活动单券成功发放",
 "1.构造 1 个合法活动(有效 couponId+合法 idempotentId≤29位)的请求体\n2.发起请求\n3.校验响应",
 "code=200,msg=\"\",body 含1条:messageCode=\"0\",message=\"领取成功\",encryptCouponNumber 与 couponReceiveTime 非null",
 "BR1,BR2,BR10,PR1"),
("TC-014","P0","功能","发券主流程","正路径-30券全部成功","上限30个活动全部成功",
 "1.构造 30 个不同 couponId、各自独立幂等值的活动\n2.发起请求\n3.校验响应",
 "code=200,body 返回30条,全部 messageCode=\"0\",响应时间符合预期,responseToken 唯一",
 "BR7,CR8"),
("TC-015","P0","异常","发券主流程","全部失败-code≠200","触发全局失败(如必填缺失/活动整体异常)",
 "1.构造触发全局失败的请求(如缺 memGuid)\n2.发起请求\n3.校验响应",
 "code≠200(如00201),msg 含失败原因,body=null,responseToken 返回",
 "BR3,PR2,CR1"),
("TC-016","P0","功能","发券主流程","部分失败-code=200+部分拦截","同请求内部分活动成功部分被拦截",
 "1.构造 2 个活动:1个可领取、1个触发拦截(如已过领取时间)\n2.发起请求\n3.逐券校验",
 "code=200,msg=\"\";成功券 messageCode=\"0\"+券码有值;失败券 messageCode≠0+券码null;两券结果互不影响",
 "BR2,PR1,BR10"),
("TC-017","P1","功能","发券主流程","单券拦截-已过领取时间","领取时间外活动被拦截(拦截码推断)",
 "1.构造领取时间已过的活动\n2.发起请求\n3.校验失败券字段",
 "code=200,该券 messageCode=114(推断),message=\"已过领取时间,下次趁早哦!\",encryptCouponNumber/couponReceiveTime=null",
 "BR2,PR4,G1(推断)"),
("TC-018","P2","功能","发券主流程","成功响应msg为空","code=200 时 msg 恒为空",
 "1.构造成功发券请求\n2.校验 msg 字段",
 "code=200 时 msg=\"\"",
 "BR4"),
("TC-019","P2","功能","发券主流程","responseToken唯一性","每次调用响应 token 唯一",
 "1.先后发起两次不同业务请求\n2.比对两次 responseToken",
 "两次 responseToken 均非空且互不相同",
 "PR1"),
("TC-020","P0","集成","幂等","同请求重试-同幂等值","同活动同幂等值重试不重复发券",
 "1.构造活动A+幂等值X,发起请求,记录响应R1\n2.原样重试同一请求,记录响应R2\n3.比对R1/R2并核对发券结果",
 "R2 与 R1 结果一致(同 messageCode/券码),零重复发放;后端幂等存储生效",
 "BR5,CR9,R1"),
("TC-021","P1","集成","幂等","同活动不同幂等值","同活动换新幂等值视为新请求",
 "1.活动A+幂等值X 发券成功\n2.活动A+幂等值Y 再次请求\n3.记录结果",
 "按新请求处理(是否可再领取决于限领规则),响应正常;不与 X 冲突",
 "BR5,BR6"),
("TC-022","P2","集成","幂等","一次请求内独立幂等值","同请求内多活动各自独立幂等",
 "1.构造 2 个活动分别带幂等值X1、X2(X1≠X2)\n2.发起请求\n3.校验两券结果",
 "两活动按各自幂等值独立处理,互不干扰;重试时各自沿用原值",
 "BR6"),
("TC-023","P1","集成","幂等","部分失败后原幂等重试","部分失败请求整体重试",
 "1.构造含成功券+失败券的请求,记录响应R1(部分失败)\n2.以相同活动+相同幂等值整体重试,记录R2\n3.比对",
 "R2 返回原结果:原成功券不重复发放(幂等),原失败券仍返回原拦截码;零新增发放",
 "BR5,PR1,R1"),
("TC-024","P1","集成","配额-门店","先到先得不传storeId","先到先得配额模式下省略门店",
 "1.对先到先得配额的券活动,请求体不传 storeId\n2.发起请求\n3.记录响应",
 "正常发券,不因缺 storeId 报错",
 "CR5,BR1"),
("TC-025","P1","异常","配额-门店","平均配额缺storeId","平均配额模式必须传门店",
 "1.对平均配额的券活动,请求体不传 storeId\n2.发起请求\n3.记录响应",
 "code≠200(如00201),msg 提示门店必填",
 "CR5,R4"),
("TC-026","P2","异常","配额-门店","自定义配额缺storeId","自定义配额模式必须传门店",
 "1.对自定义配额的券活动,请求体不传 storeId\n2.发起请求\n3.记录响应",
 "code≠200(如00201),msg 提示门店必填",
 "CR5,R4"),
("TC-027","P1","异常","配额-门店","storeId后台不存在","传入门店编号未在后台登记",
 "1.构造 storeId 为不存在编号的请求\n2.发起请求\n3.记录响应",
 "报错,code≠200,msg 提示门店无效/不存在;不发券",
 "CR5,G5"),
("TC-028","P2","集成","配额-门店","门店配额耗尽","有效门店但配额已用完",
 "1.构造 storeId 有效但配额已耗尽的请求\n2.发起请求\n3.记录响应",
 "该券被拦截,code=200 且该券 messageCode≠0(配额类拦截),券码null",
 "CR5,R4"),
("TC-029","P2","功能","响应处理","失败券null字段","拦截/失败券的券码与时间字段为空",
 "1.构造一张失败券响应\n2.校验失败券的 encryptCouponNumber/couponReceiveTime",
 "失败券两字段为 null,messageCode/message 有值",
 "BR9,PR4"),
("TC-030","P2","功能","响应处理","code≠200时body=null","全局失败响应结构",
 "1.触发 code≠200 场景\n2.校验响应结构",
 "body=null,msg 含原因,responseToken 仍返回",
 "PR2"),
("TC-031","P2","边界","响应处理","空couponInfos合法","空数组不报错(G2确认合法)",
 "1.构造 couponInfos=[] 的请求体\n2.发起请求\n3.记录响应",
 "合法处理不报错;断言实测:body=[] 或等效空结果,code 语义以实测为准",
 "CR4,G2(待实测)"),
("TC-032","P2","功能","响应处理","couponId重复去重","重复活动编号去重处理(G3确认)",
 "1.构造 couponInfos 内 2 条相同 couponId(不同幂等值)\n2.发起请求\n3.记录响应",
 "后端去重:仅按唯一 couponId 处理一次,不整单拒绝;响应仅返回去重后结果",
 "BR8,CR6,PR3,G3(待实测)"),
("TC-033","P2","功能","响应处理","字段类型与枚举","成功券字段类型/枚举合规",
 "1.构造成功发券请求\n2.校验 body[0] 各字段",
 "couponType∈{0,1,2};rtDiscountType∈1~13;useType∈{0,1,2,3};deliveryType 由 1/2/4/7 逗号组合;vouchersDiscount/vouchersPrice/scopeDescription 非null",
 "BR10"),
("TC-034","P1","边界","参数校验","couponInfos=31条(超上限)","超过一次调用30活动上限",
 "1.构造 31 个不同活动的请求体\n2.发起请求\n3.记录响应",
 "被拒绝,code≠200,msg 提示活动数超上限(≤30)",
 "BR7,CR8,R3"),
("TC-035","P3","性能","发券主流程","30活动大报文响应","满载报文响应时间",
 "1.构造 30 活动 + 正常字段长度的大报文\n2.发起请求,记录耗时\n3.重复 5 次取 P95",
 "全部成功处理;P95≤3s(阈值待环境校准);无超时/连接中断",
 "BR7"),
("TC-036","P1","安全","参数校验","memGuid/cardId不匹配","会员ID与卡号非同一会员",
 "1.构造 memGuid 与 cardId 不匹配的请求体\n2.发起请求\n3.记录响应",
 "被拒绝或拦截(code≠200 或该券 messageCode≠0),不发券",
 "CR1,CR2"),
("TC-037","P3","安全","参数校验","注入攻击","字符串字段注入尝试",
 "1.对 couponId/scopeDescription 等字段注入 SQL 片段与脚本(如 ' OR 1=1--、<script>)\n2.发起请求\n3.校验响应",
 "无注入执行/无鉴权绕过;正常拒绝或转义;无堆栈泄漏",
 "CR6"),
("TC-038","P3","边界","参数校验","超长字段","超长字段实际行为记录(G6不设断言)",
 "1.构造超长 memGuid/cardId 等字段请求\n2.发起请求\n3.记录实际行为",
 "仅记录实际响应(接受/拒绝/截断),不设断言;用于后续补充规范",
 "CR1,G6(记录)"),
("TC-039","P2","端到端","端到端","游戏厂商无门槛发券全链路","第三方调用到券可用闭环",
 "1.第三方系统以合法参数调用发券接口\n2.校验发券成功\n3.校验券码可用于核销链路(无门槛)",
 "发券成功(code=200,messageCode=0),加密券码返回,券可正常核销/使用",
 "BR1,BR10"),
("TC-040","P3","端到端","端到端","部分失败重试闭环","部分失败后整体重试结果一致",
 "1.发起部分失败请求,记录R1\n2.原幂等重试,记录R2\n3.核对券发放总量",
 "R2 与 R1 一致,成功券零重复、失败券原码返回;库存/发放总量无重复",
 "BR5,PR1"),
("TC-041","P3","性能","幂等","同会员并发领券","并发竞争下的幂等/限领正确性",
 "1.同一 memGuid+cardId 对同一活动并发发起 N(如10)个请求(不同幂等值)\n2.等待全部返回\n3.核对发券结果",
 "限领规则生效:发放数量不超限;无重复发放/无脏数据;响应可识别",
 "BR5,R1"),
("TC-042","P3","异常","发券主流程","依赖服务不可用","幂等存储/门店服务异常时行为",
 "1.模拟发券服务依赖(幂等存储/门店校验)不可用\n2.发起请求\n3.记录响应",
 "返回可识别错误码(code≠200,msg 明确),无500/堆栈泄漏;不产生部分发放脏状态",
 "PR2,R1"),
("TC-043","P2","端到端","端到端","混合结果全链路","成功+失败混合的完整业务链路",
 "1.第三方系统一次调用含 1 个可领取活动 + 1 个触发拦截活动\n2.校验成功券可核销、失败券按原码返回\n3.失败券修正后(如改有效券/换时间)以新幂等值重试\n4.校验可恢复并发放",
 "混合结果正确处理:成功券 messageCode=0 且可用;失败券原码拦截;重试后失败券恢复发放且不重复;全程零重复发放",
 "BR1,BR2,PR1,BR5"),
]

wb = openpyxl.Workbook()
ws = wb.active
ws.title = "发券接口测试用例"

# 按模块分组排序(保持组内编号序),产出干净的分组结构
MODULE_ORDER = ["参数校验", "发券主流程", "幂等", "配额-门店", "响应处理", "端到端"]
CASES_SORTED = sorted(CASES, key=lambda c: (MODULE_ORDER.index(c[3]), int(c[0].split("-")[1])))
module_rows = len({c[3] for c in CASES_SORTED})

# 表头
for c, h in enumerate(HEADERS, 1):
    cell = ws.cell(row=1, column=c, value=h)
    cell.font = HEADER_FONT
    cell.fill = HEADER_FILL
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = THIN

# 数据 + 模块分隔行
row = 2
current_module = None
for case in CASES_SORTED:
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

# 列宽
widths = [10, 8, 10, 12, 22, 26, 46, 46, 10, 18, 10, 10]
for i, w in enumerate(widths, 1):
    ws.column_dimensions[get_column_letter(i)].width = w
ws.freeze_panes = "A2"

wb.save(OUT)
print(f"OK saved: {OUT}")
print(f"用例数: {len(CASES_SORTED)} (模块分组: {module_rows})")
from collections import Counter
print("优先级分布:", dict(Counter(c[1] for c in CASES)))
print("类型分布:", dict(Counter(c[2] for c in CASES)))
