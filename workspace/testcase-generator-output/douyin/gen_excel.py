#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成抖音预查询接口测试用例 Excel(testcase-generator v1.2.0 · 阶段三)"""
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

OUT = "/root/.openclaw/workspace/testcase-generator-output/douyin/抖音预查询接口测试用例_20261012.xlsx"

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
# ============ 模块1: 参数校验 ============
("TC-004","P1","异常","参数校验","activityIdList超5条","活动id数量>5",
 "1.构造 activityIdList 含 6 个不同活动id\n2.发起请求\n3.记录响应",
 "code≠200(如00201),msg 提示活动id最多5条,data=null",
 "BR3,CR3,PR1"),
("TC-005","P2","异常","参数校验","mobile格式非法","mobile 非合法手机号",
 "1.构造 mobile=\"12345\"、\"abc\"、\"1301301301\"(10位)等非法值\n2.逐一发起请求\n3.记录响应",
 "全部被拒绝或按不可用处理,code≠200(如00201);无500/堆栈泄漏",
 "CR1,CR10,G2(推断)"),
("TC-006","P1","边界","参数校验","activityIdList恰5条(上限)","活动id数量恰为上限",
 "1.构造 activityIdList 含 5 个不同活动id\n2.发起请求\n3.记录响应",
 "正常处理,不被数量校验拒绝",
 "BR3,CR3"),
("TC-007","P2","边界","参数校验","activityIdList恰1条(下限)","单活动查询",
 "1.构造 activityIdList 含 1 个活动id\n2.发起请求\n3.记录响应",
 "正常处理,进入抖音单活动预查询流程",
 "BR3"),
# ============ 模块2: 预处理 ============
("TC-009","P1","功能","预处理","活动id去空","activityIdList 含空串元素",
 "1.构造 activityIdList=[\"A1001\",\"\",\"A1002\"] 的请求体\n2.发起请求\n3.校验后端处理与响应",
 "空串元素被过滤,仅对有效id发起抖音预查询;响应 activityIdList 不含空串",
 "BR4,CR4,PR6"),
("TC-010","P1","功能","预处理","活动id去重","activityIdList 含重复id",
 "1.构造 activityIdList=[\"A1001\",\"A1001\",\"A1002\"] 的请求体\n2.发起请求\n3.校验调用与响应",
 "重复id仅对唯一值发起一次抖音预查询;响应 activityIdList 已去重",
 "BR4,CR5,PR6"),
("TC-011","P1","功能","预处理","活动id保序","多活动返回顺序与入参一致",
 "1.构造 activityIdList=[\"A1001\",\"B1002\",\"C1003\"] 的请求体\n2.发起请求\n3.比对响应 activityIdList 顺序",
 "响应 data.activityIdList 顺序与入参一致(保序),仅含可领活动",
 "BR4,CR6,BR11,PR7"),
("TC-012","P2","异常","预处理","物料缺失-999999","调用抖音所需物料配置缺失",
 "1.模拟 mchid/serial_no 等抖音物料配置缺失\n2.发起请求\n3.记录响应",
 "code≠200(如999999),msg 提示物料缺失/配置自检失败;不发起对抖音的调用",
 "BR5,PR2,CR7"),
("TC-013","P0","功能","预处理","openid生成正确性","openid=SHA256(mobile)小写hex",
 "1.已知 mobile=\"13013013013\"\n2.本地计算 sha256(mobile) 小写hex\n3.抓包/日志核对传给抖音的 openid",
 "openid = SHA256(mobile) 小写十六进制;与本地预计算一致;URL 路径使用该 openid",
 "BR5,PR3,R3"),
("TC-052","P1","异常","参数校验","mobile号段非法","非运营商号段(200/000开头)",
 "1.构造 mobile=\"20013013013\"、\"00013013013\"\n2.发起请求\n3.记录响应",
 "被拒绝或按无效用户处理(code≠200 或返回不可领),无500;不进入正常查询",
 "BR1,CR1,CR10,G2(推断)"),
("TC-053","P2","功能","参数校验","mobile虚拟号段","1069/虚拟号段手机号",
 "1.构造 mobile=\"10690123456\" 等虚拟/特殊号段\n2.发起请求\n3.记录实际行为",
 "记录实际行为(正常查询/拒绝),不设硬断言;用于补充规范",
 "CR1,CR10,G2(记录)"),
("TC-054","P2","功能","参数校验","mobile带+86前缀","mobile 含 +86 前缀",
 "1.构造 mobile=\"+8613013013013\"\n2.发起请求\n3.记录实际行为",
 "记录实际行为(trim后正常/拒绝),不设硬断言;用于补充规范",
 "CR1,CR10,G2(记录)"),
("TC-055","P2","功能","参数校验","mobile前后空格","mobile 含前后空白字符",
 "1.构造 mobile=\" 13013013013 \"\n2.发起请求\n3.记录实际行为",
 "记录实际行为(trim后正常/拒绝),不设硬断言;用于补充规范",
 "CR1,CR10,G2(记录)"),
("TC-056","P0","功能","参数校验","不存在活动id","activityIdList 含不存在活动",
 "1.构造 activityIdList=[\"A9999\"](后台不存在)的请求\n2.发起请求\n3.校验响应",
 "该活动按不可领处理(抖音侧 REJECT 或本服务过滤,实测校准);不报系统错误;不影响其他活动判定",
 "BR2,BR7,BR4,PR6,G4(推断)"),
("TC-057","P1","功能","参数校验","已结束活动","activityIdList 含已结束活动",
 "1.构造 activityIdList=[已结束活动id] 的请求\n2.发起请求\n3.校验响应",
 "该活动按不可领处理;isClaimable 聚合不含该活动;无500",
 "BR7,BR4,PR6"),
("TC-058","P1","功能","参数校验","未开始活动","activityIdList 含未开始活动",
 "1.构造 activityIdList=[未开始活动id] 的请求\n2.发起请求\n3.记录实际行为",
 "记录实际行为(可领/不可领以抖音返回为准),不设硬断言;用于补充规范",
 "BR7,PR6,G4(记录)"),
("TC-059","P2","功能","参数校验","已下线/无效活动","activityIdList 含已下线活动",
 "1.构造 activityIdList=[已下线/无效活动id] 的请求\n2.发起请求\n3.校验响应",
 "该活动按不可领处理或由抖音返回 REJECT;无500;不影响其他活动",
 "BR7,BR4,PR6"),
("TC-014","P3","边界","预处理","openid一致性与长度","相同mobile多次调用openid稳定",
 "1.同一 mobile 先后发起2次预查询\n2.抓包比对两次 openid\n3.核对 openid 为64位小写hex",
 "两次 openid 完全一致且为64位小写hex;不同mobile openid 不同",
 "BR5,R3"),
# ============ 模块3: 抖音调用 ============
("TC-015","P0","集成","抖音调用","正路径-单活动可领(PASS)","单活动抖音返回 PASS",
 "1.构造 activityIdList=[可领活动id] 的合法请求\n2.发起请求\n3.校验响应",
 "code=200,msg=\"\",data.isClaimable=true,data.activityIdList 含该活动id;抖音返回 PASS",
 "BR7,BR12,PR3,PR6,PR7"),
("TC-016","P0","集成","抖音调用","正路径-多活动部分可领","PASS+REJECT 混合",
 "1.构造 activityIdList=[可领A1001,不可领B1002] 的请求\n2.发起请求\n3.校验响应",
 "code=200,isClaimable=true(任一可领-推断),activityIdList 仅含可领活动 A1001;保序",
 "BR7,PR6,PR7,G1(推断)"),
("TC-017","P1","集成","抖音调用","单活动不可领(REJECT)","抖音返回 REJECT",
 "1.构造 activityIdList=[不可领活动id] 的合法请求\n2.发起请求\n3.校验响应",
 "code=200,data.isClaimable=false(推断),data.activityIdList 为空或仅含不可领标识(实测校准)",
 "BR7,PR7,G1(推断)"),
("TC-018","P1","集成","抖音调用","并行调用1~5活动","线程池 asyncTaskExecutor 并行",
 "1.构造 activityIdList 含 5 个活动id\n2.发起请求\n3.抓包/日志核对调用时序",
 "5个活动经线程池并行发起抖音预查询(非串行);总耗时低于串行累加;全部正常返回",
 "BR6,PR3"),
("TC-019","P1","集成","抖音调用","请求头签名正确性","Authorization: DouyinPay-RSA",
 "1.正常发起预查询\n2.抓包核对请求头 Authorization\n3.校验签名要素(mchid/nonce_str/timestamp/serial_no/signature)",
 "请求头含 DouyinPay-RSA 及 mchid/nonce_str/timestamp/serial_no/signature 全部要素;签名可被抖音验签通过",
 "BR5,PR3,CR7"),
("TC-020","P1","集成","抖音调用","查询参数正确性","activity_id/mchid/identity_type",
 "1.正常发起预查询\n2.抓包核对查询串",
 "URL 查询参数含 activity_id=入参id、mchid=配置值、identity_type=phone;与文档一致",
 "PR3,CR7"),
("TC-021","P2","集成","抖音调用","mchid取自配置","mchid 来源校验",
 "1.正常发起预查询\n2.核对 mchid 值与后台物料配置一致",
 "mchid 与物料配置中的商户号一致;配置变更后生效",
 "PR3,CR7"),
# ============ 模块4: 回包处理 ============
("TC-022","P0","安全","回包处理","抖音回包验签失败","验签强校验失败",
 "1.模拟抖音回包签名被篡改/密钥不匹配\n2.发起请求\n3.记录响应",
 "验签失败→该活动按不可领处理;记 ERROR 日志;不出现 isClaimable 误判为 true",
 "BR8,CR8,R1"),
("TC-023","P1","安全","回包处理","RetCode≠PR000000","抖音 RetCode 非成功码",
 "1.模拟抖音回包 RetCode≠PR000000(如业务拒绝码)\n2.发起请求\n3.记录响应",
 "RetCode 校验失败→按不可领处理;activityIdList 不含该活动",
 "BR7,CR9,PR6"),
("TC-024","P1","异常","回包处理","单条调用异常","单个活动抖音调用抛异常",
 "1.模拟某活动抖音调用网络异常/500\n2.发起请求\n3.记录响应与日志",
 "该活动记 ERROR(含 x-tt-logid);按不可领处理;不影响其他活动正常判定",
 "BR9,PR6,R2"),
("TC-025","P1","异常","回包处理","单条调用超时","单个活动抖音调用超时",
 "1.模拟某活动抖音调用超过约定等待时间\n2.发起请求\n3.记录响应",
 "该活动超时→记 ERROR→按不可领处理;其余活动仍正常返回",
 "BR9,BR10,R2"),
("TC-026","P1","边界","回包处理","整体等待3000ms","整体等待默认3000ms超时",
 "1.模拟全部/部分抖音调用阻塞至整体等待阈值\n2.发起请求\n3.记录整体耗时与响应",
 "整体等待默认3000ms;超时/中断按不可领处理;总耗时受3000ms约束",
 "BR10,PR6,R2"),
("TC-027","P1","功能","回包处理","PASS/REJECT枚举判定","抖音 pre_query_result 枚举",
 "1.分别模拟抖音返回 pre_query_result=PASS 与 REJECT\n2.发起请求\n3.核对判定映射",
 "PASS→可领、REJECT→不可领;判定与枚举一一对应",
 "BR7,PR7"),
("TC-028","P2","异常","回包处理","抖音回包格式异常","缺 pre_query_result/结构不符",
 "1.模拟抖音回包缺 pre_query_result 或 JSON 结构异常\n2.发起请求\n3.记录响应",
 "按不可领处理(缺省兜底);记 ERROR 日志;不误判为可领",
 "BR9,PR6"),
("TC-029","P2","安全","回包处理","x-tt-logid日志记录","异常/超时含 x-tt-logid",
 "1.模拟单条异常或超时\n2.检查 ERROR 日志内容",
 "ERROR 日志含 x-tt-logid(抖音链路追踪ID),便于排查",
 "BR9,PR6"),
# ============ 模块5: 响应聚合 ============
("TC-030","P0","功能","响应聚合","成功响应结构","code=200 响应字段完整",
 "1.正常发起可领预查询\n2.校验响应结构",
 "code=\"200\",msg=\"\",responseToken 非空,data 含 isClaimable(Boolean)+activityIdList(List)",
 "BR12,PR4,PR5,PR7"),
("TC-031","P1","功能","响应聚合","isClaimable=true返回列表","可领活动列表正确",
 "1.构造 activityIdList=[可领A1001,可领A1002] 的请求\n2.发起请求\n3.校验 data",
 "isClaimable=true;activityIdList=[\"A1001\",\"A1002\"](保序、已去重)",
 "BR11,PR5,PR6"),
("TC-032","P2","功能","响应聚合","isClaimable=false场景","全不可领时聚合结果",
 "1.构造 activityIdList=[不可领id1,不可领id2] 的请求\n2.发起请求\n3.校验 data",
 "isClaimable=false(推断);activityIdList 行为以实测校准(空列表 或 空);不误报可领",
 "PR5,PR7,G1(推断)"),
("TC-033","P2","功能","响应聚合","responseToken唯一性","每次调用响应token唯一",
 "1.先后发起两次不同业务请求\n2.比对两次 responseToken",
 "两次 responseToken 均非空且互不相同",
 "PR4"),
("TC-034","P2","功能","响应聚合","msg语义","code=200 时 msg 为空",
 "1.正常发起预查询成功\n2.校验 msg 字段",
 "code=200 时 msg=\"\"",
 "BR12,PR4"),
# ============ 模块6: 性能/端到端 ============
("TC-036","P2","性能","性能","5活动并行响应时间","满载并行响应时间",
 "1.构造 5 个活动的请求报文\n2.发起请求,记录耗时\n3.重复 5 次取 P95",
 "全部正常返回;P95≤3000ms(整体等待阈值);无超时/连接中断",
 "BR6,BR10"),
("TC-037","P3","性能","性能","并发压测","多用户同时预查询",
 "1.以 N(如50)并发用户同时发起预查询\n2.等待全部返回\n3.统计成功率与响应分布",
 "全部成功或按限流策略拒绝;无500/堆栈泄漏;系统不雪崩",
 "BR6,R4"),
("TC-038","P2","安全","安全","注入攻击","mobile/activityIdList 注入尝试",
 "1.对 mobile 与 activityIdList 注入 SQL 片段/脚本(如 ' OR 1=1--、<script>)\n2.发起请求\n3.校验响应",
 "无注入执行/无鉴权绕过;正常拒绝或转义;无堆栈泄漏",
 "CR1,CR2"),
("TC-039","P3","安全","安全","日志脱敏","mobile 明文是否脱敏",
 "1.正常发起预查询\n2.检查应用日志/抖音调用日志中的 mobile 与 openid",
 "日志中 mobile 脱敏或经 SHA256 后存储,不泄露明文手机号",
 "BR5"),
("TC-040","P3","端到端","端到端","超时兜底全链路","整体超时/中断不阻塞",
 "1.模拟抖音侧整体超时/中断\n2.发起请求\n3.校验最终响应与后续可用性",
 "超时/中断按不可领兜底返回,code=200 语义正常(推断);不 hang 不 500;上游可继续发起领券流程",
 "BR10,PR6"),
("TC-042","P3","端到端","端到端","预查询到领券闭环","预查询结果与领券链路一致",
 "1.预查询返回可领活动A\n2.直接对活动A发起领券\n3.核对领券结果",
 "预查询可领的活动可正常领券;预查询不可领的活动领券被拦截;两链路判定一致",
 "BR7,PR7,PR6"),
("TC-043","P2","性能","性能","单活动响应时间基准","单活动查询耗时基线",
 "1.构造 1 个活动的请求\n2.发起请求,记录耗时\n3.重复 10 次取 P95",
 "P95 响应时间在约定基线内(阈值待环境校准);无超时",
 "BR6,BR10"),
("TC-044","P3","性能","性能","活动数递增耗时对比","1/3/5 活动耗时趋势",
 "1.分别构造 1、3、5 个活动的请求\n2.各自重复 3 次,记录平均耗时\n3.对比趋势",
 "耗时随活动数增幅可控(并行优于串行);5 活动 P95≤3000ms",
 "BR6,BR10"),
("TC-045","P2","性能","性能","超时场景整体耗时约束","部分超时时整体耗时上限",
 "1.模拟 5 活动中 2 个抖音调用阻塞\n2.发起请求\n3.记录整体耗时",
 "整体耗时受 3000ms 等待阈值约束,不无限等待;超时活动按不可领",
 "BR10,PR6"),
("TC-046","P2","安全","安全","mobile畸形超长字段","mobile 超长/畸形字符",
 "1.构造 mobile 为 100 位字符/含控制符/含空格\n2.发起请求\n3.记录响应",
 "正常拒绝或转义,无500/堆栈泄漏;不进入 SHA256/openid 异常分支",
 "CR1,CR10"),
("TC-047","P3","安全","安全","超大activityIdList","活动id列表远超上限",
 "1.构造 activityIdList 含 100 个元素\n2.发起请求\n3.记录响应与资源表现",
 "被数量校验拒绝(≤5),无资源耗尽/无异常;或按限流策略处理",
 "BR3,CR3"),
("TC-048","P3","安全","安全","请求重放","相同请求重复提交",
 "1.同一合法请求原样重放 3 次\n2.核对响应与后端调用",
 "3 次均正常返回,响应一致;不产生重复副作用(预查询无发券副作用);重放被风控识别或幂等处理(实测校准)",
 "BR12,PR4"),
("TC-049","P2","端到端","端到端","多手机号openid隔离","不同用户查询互不影响",
 "1.用手机号A查询活动1,手机号B查询活动1\n2.比对 openid 与响应",
 "两用户 openid 不同,各自结果独立,互不串扰",
 "BR5,PR3"),
("TC-050","P3","端到端","端到端","上游失败重试一致性","部分失败后整体重试",
 "1.构造含可领+超时活动的请求,记录响应R1\n2.整体重试,记录R2\n3.比对结果",
 "R2 与 R1 可领结果一致;超时活动状态以重试时抖音返回为准;无脏数据",
 "BR9,BR10"),
("TC-051","P2","端到端","端到端","并发预查询到领券闭环","多用户并发预查询+领券",
 "1.多用户并发发起预查询\n2.对预查询可领的活动发起领券\n3.核对领券结果与预查询一致",
 "预查询与领券判定一致;并发下无错配/无脏数据;链路稳定",
 "BR7,PR7"),
]

wb = openpyxl.Workbook()
ws = wb.active
ws.title = "抖音预查询接口测试用例"

# 按模块分组排序(保持组内编号序),产出干净的分组结构
MODULE_ORDER = ["参数校验", "预处理", "抖音调用", "回包处理", "响应聚合", "性能", "安全", "端到端"]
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
