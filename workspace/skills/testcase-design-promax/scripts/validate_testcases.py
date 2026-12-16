#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
测试用例机器校验（阶段 3 自评审硬门禁）v3.5

用法:
    python validate_testcases.py <用例文件.md|.json> [--no-quota] [--lenient] [--json]

校验项（30 项）:
    结构类
    1. 9 列齐全（Markdown 表头 or JSON 字段），支持一个文件多张用例表
    2. 用例编号格式 TC_{模块}_{功能}_{三位序号} 且唯一
    3. 用例级别 P0-P3、风险等级 高/中/低、测试类型受控词表
    4. 用例级别配额（P0<=20%, P1<=40%, P0+P1>=60%, P2<=30%, P3<=10%）
    5. 必填单元格非空
    6. 步骤与预期条数 1:1（禅道按序号配对，多一条少一条都会导入错位）
    7. 步骤/预期逐条编号（1. 2. 3.）

    措辞类
    8. 预期结果禁模糊词（正常/正确/符合预期/无异常）
    9. 步骤/预期禁「是否…」待判定措辞（字段名本身含"是否"的除外）
   10. 步骤禁概括性观察对象（「查看/核对 + 文案/内容/信息/提示」收尾）
   11. 全文禁绝对化措辞（100%覆盖/全覆盖/无遗漏），只扫用例单元格，不误伤说明文字

    标题类
   12. 字数 <=20（硬上限 24）
   13. 禁期望值入标题
   14. 禁双焦点
   15. 同前缀堆砌 >=3 条、中英文与数字之间缺空格、标题重复

    追溯类
   16. 规则覆盖映射：每条 R 有对应用例、声明的用例数与实际解析一致、用例编号真实存在、
       用例内交叉引用的编号真实存在；接口/数据类用例须覆盖 null/空串/纯空格
   17. 首尾空白（铁律 10）：预期写「接受/成功」却没写查库核对 -> 提示；接口类用例
       完全无首尾空白场景 -> 提示

    数据与上下游类（v2.5 新增）
   18. 测试数据编号：用例引用的【Dxx】必须能在《测试数据基线》表里找到（引用无出处 -> ERROR）
   19. 上下游覆盖（铁律 11）：全文无上下游表述 -> 提示；涉及上游异常但预期无兜底痕迹 -> 提示
   20. 阶段 1 交付物：无《需求评审报告》/《测试数据基线》章节 -> 提示

    预期质量类（v2.6 新增）
   21. 预期纯净度（铁律 12）：预期含溯源/假设标注（"（按流程图…）""⚠️假设"）-> ERROR
   22. 纯否定预期（铁律 13）：只有"不触发/无拦截"而无正向断言 -> ERROR
   23. 断言不存在的对象（铁律 14）：断言被过滤/截断数据"排末位""不存在的那条" -> ERROR
   24. 占位描述（铁律 16）：比较类用例写"多券/若干/各一张/类型不同两张" -> ERROR
   25. 预置可构造性（铁律 15）：预置未写数据来源、上游造不出来 -> INFO 汇总
   26. string 字段传 null（铁律 8）：按类型取空值样本，string 不得用 null -> ERROR

    比较与转译类（v2.7 新增）
   27. 共线检测（铁律 16）：比较类用例期望方全维度占优 -> 提示；缺《变量控制表》-> INFO
       转译检测（铁律 17）：预期含"方向一致/符合…规则/按…规则过滤" -> ERROR；
       标题含实现黑话（分桶/挂载/透传/打标）-> WARN

    29. 阶段一门禁：存在未答复阻塞问题 -> ERROR（阻塞未清时不得产出用例表）
   30. 测试点复杂度评价：高复杂度测试点（评分 5+）缺方法产出记录或对应用例 -> ERROR

参数:
    --lenient   把「软」错误（措辞类 8/9/10、配对 6）降级为 WARN，用于评审存量用例
    --no-quota  跳过级别配额（小规模用例集）
    --json      以 JSON 输出报告

退出码: 0 全部通过；1 存在 ERROR（WARN 不影响退出码）
仅依赖 Python 标准库。
"""

import argparse
import json
import re
import sys
from pathlib import Path

# ---------- 受控词表 ----------
COLUMNS = ["用例编号", "测试类型", "功能模块", "测试标题", "用例级别",
           "预置条件", "测试步骤", "预期结果", "风险等级"]

TEST_TYPES = {
    "功能测试", "接口测试", "数据测试", "安全测试", "异常测试",
    "性能测试", "兼容性测试", "权限测试", "并发测试", "集成测试",
}
LEVELS = ["P0", "P1", "P2", "P3"]
RISKS = {"高", "中", "低"}

ID_RE = re.compile(r"^TC_[A-Z0-9]{2,10}_[A-Z0-9]{2,10}_\d{3}$")
ID_TOKEN_RE = re.compile(r"TC_[A-Z0-9]{2,10}_[A-Z0-9]{2,10}_\d{3}")

# 模糊词：正常态/正确性 属状态名与名词，不算模糊；"非正常" 也不算
VAGUE_RE = re.compile(r"(?<![非不])(正常(?!态|状态)|正确(?!性)|符合预期|无异常|没问题|一切正常)")
ABSOLUTE_WORDS = ["100%覆盖", "100% 覆盖", "全覆盖", "无遗漏", "完全覆盖", "零遗漏"]

# 协议/规则类：步骤必须写实
PROTOCOL_TYPES = {"接口测试", "数据测试"}
PROTOCOL_HINT = re.compile(r"(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS|/api/|/v\d/|SELECT|UPDATE|INSERT)", re.I)
UI_PLACEHOLDER = "由执行人"

# 步骤/预期中的「是否」式待判定措辞（把判定权推给执行人，结果不可复现）。
# 先遮蔽本身含"是否"的字段名，避免误报。
YESNO_FIELD_RE = re.compile(r"是否(?:模拟运费|必填|启用|默认|删除|可见|可选|生效|签署|开票)")
YESNO_RE = re.compile(
    r"(?:观察|查看|检查|核对|确认|判断|验证)\s*是否"
    r"|是否\s*(?:正确|一致|正常|异常|成功|失败|通过|拦截|弹出|出现|展示|显示|存在|为空|保留|恢复|清空|锁定|可编辑|可修改)"
)

# 概括性观察描述：泛指名词恰好收尾（后面紧跟分隔符/行尾），说明它自己当了宾语，没有指代对象。
# 「查看基本信息下方小字」这类带区块名+元素的写法不会命中。
GENERIC_OBSERVE_RE = re.compile(
    r"(?:查看|核对|检查|确认|判断|观察)[^，。；、]{0,6}?"
    r"(?:文案|内容|信息|提示|相关|相应|情况)"
    r"(?=$|<br|；|;|，|、|,)"
)

# 标题质量（细则见 references/用例标题规范.md）
TITLE_SOFT_MAX = 20      # 建议上限
TITLE_HARD_MAX = 24      # 硬上限，超过直接判 ERROR
TITLE_EXPECT_RE = re.compile(
    r"(返回\s*(?:true|false)"
    r"|为\s*(?:true|false)"
    r"|[A-Za-z_]\w*\s*=\s*(?:true|false)"
    r"|(?:返回|为|得到|输出|结果)\s*空\s*(?:列表|数组|数据)"
    r"|错误码\s*[:=]?\s*\d{3,}"
    r"|\bcode\s*[:=]\s*\d{3,}"
    r"|[“\"][^”\"]{2,}[”\"])", re.I)
# 双焦点信号词
TITLE_MULTI_FOCUS = re.compile(r"(且|其余|不受影响|同时)")
# 中英文/数字之间缺空格
TITLE_MIX_RE = re.compile(r"([\u4e00-\u9fff])([A-Za-z0-9])|([A-Za-z0-9])([\u4e00-\u9fff])")
# 前缀堆砌阈值
TITLE_PREFIX_MIN = 3

# 配额
QUOTA = {"P0": (0, 0.20), "P1": (0, 0.40), "P2": (0, 0.30), "P3": (0, 0.10)}
MIN_TOTAL_FOR_QUOTA = 10
P01_FLOOR = 0.60

# 规则映射表：| R1 | §1.1 | 摘要 | 类型 | 对应用例 | 用例数 |
RULE_ROW_RE = re.compile(r"^\|\s*(R\d+)\s*\|")
REF_RANGE_RE = re.compile(r"^([A-Z][A-Z0-9]*)_(\d{3})\s*[~-]\s*(?:([A-Z][A-Z0-9]*)_)?(\d{3})$")
REF_SHORT_RE = re.compile(r"^([A-Z][A-Z0-9]*)_(\d{3})$")

# 测试数据基线（阶段 1 ④ 数据画像）：表里定义 | D01 | …，用例用【D01】引用
DATA_DEF_RE = re.compile(r"^\|\s*\**\s*(D\d{1,3})\s*\**\s*\|", re.M)
DATA_REF_RE = re.compile(r"【\s*(D\d{1,3})\s*】")
DATA_SEC_RE = re.compile(r"^#+\s*.*(测试数据|数据画像|数据基线)", re.M)
REVIEW_SEC_RE = re.compile(r"^#+\s*.*需求评审报告", re.M)

# 上下游（铁律 11）
UPDOWN_WORD_RE = re.compile(r"上游|下游|兜底|降级|重试|推送|对账|第三方|MQ|消息队列|同步失败|数据源")
UPSTREAM_FAIL_RE = re.compile(r"超时|不可用|无响应|返回空|无数据|查无|失败|异常|错误码|超长|格式非法")
UPSTREAM_SRC_RE = re.compile(r"上游|第三方|主数据|历史协议|入仓申请|外部接口|依赖服务|RPC|WMS|ERP")
UPDOWN_FALLBACK_RE = re.compile(
    r"兜底|降级|默认值|跳过|挂起|告警|重试|提示|FAILED|未写入|未新增|记录数不变|幂等|空值|置空")

# 非法入参（铁律 10）：需求有校验描述时，预期默认是「调用失败」
# 覆盖空格（前/后/中/纯空格）、特殊字符、空入参
INVALID_INPUT_RE = re.compile(
    r"空格|空白字符|空白符|首尾空白|零宽|制表符|\bTab\b|NBSP|U\+3000|U\+200B|U\+00A0|\\r\\n|\\t"
    r"|特殊字符|非法字符|控制字符|全角符号"
    r"|必填为空|空串|传\s*null|值为\s*null",
    re.I)
ACCEPT_WORD_RE = re.compile(r"成功|已保存|已生成|已提交|已入库|返回\s*2\d\d")
EXEMPT_RE = re.compile(r"豁免|需求.{0,16}(允许|约定|写明|明确)|自动(去除|过滤|剔除).{0,8}空格|按需求放行")
# 判定「这条确实是非法入参校验用例」：只提到空格/特殊符号的展示类用例不算
VALIDATION_HINT_RE = re.compile(r"拦截|拒绝|被拒|非法|不允许|校验|不能|失败|报错")
# 已隐含「没有写库」的表述，不必再要求显式查库
NO_WRITE_HINT_RE = re.compile(r"拦截|未保存|未新增|未生成|未写入|未变更|未产生|记录数(?:仍|不)|无新增")
DB_CHECK_RE = re.compile(
    r"数据库|库里|库中|落库|入库记录|SELECT|LENGTH|CHAR_LENGTH|TRIM|记录数|\bDB\b", re.I)


def _has_accept_wording(text):
    """预期里是否表达了「接受」。排除否定句（未成功/不保存）与条件说明（若返回 200 则记缺陷）。"""
    for m in ACCEPT_WORD_RE.finditer(text):
        prev = text[max(0, m.start() - 8):m.start()]
        if re.search(r"[未不没]", prev) or re.search(r"(若|如果|否则|假如|万一)", prev):
            continue
        return True
    return False


# JSON 字段别名
ALIAS = {
    "用例编号": ["用例编号", "编号", "case_id", "id"],
    "测试类型": ["测试类型", "类型", "test_type"],
    "功能模块": ["功能模块", "模块名称", "模块", "module"],
    "测试标题": ["测试标题", "用例名称", "用例标题", "title"],
    "用例级别": ["用例级别", "优先级", "级别", "priority", "level"],
    "预置条件": ["预置条件", "前置条件", "precondition"],
    "测试步骤": ["测试步骤", "操作步骤", "步骤", "steps"],
    "预期结果": ["预期结果", "期望结果", "expected"],
    "风险等级": ["风险等级", "风险", "risk"],
}


class Report:
    def __init__(self, lenient=False):
        self.errors = []
        self.warns = []
        self.infos = []
        self.lenient = lenient

    def err(self, where, msg, soft=False):
        if soft and self.lenient:
            self.warns.append((where, msg + "（--lenient 降级为提示）"))
        else:
            self.errors.append((where, msg))

    def warn(self, where, msg):
        self.warns.append((where, msg))

    def info(self, msg):
        self.infos.append(msg)


# ---------- 通用工具 ----------
def split_items(cell):
    """按 <br>/<br/>/换行 拆分单元格内的多条编号项。"""
    parts = re.split(r"<br\s*/?>|\n", cell or "")
    return [p.strip() for p in parts if p.strip()]


def _split_md_row(line):
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    parts = re.split(r"(?<!\\)\|", s)
    return [p.strip().replace("\\|", "|") for p in parts]


def _is_sep_row(cells):
    return all(re.fullmatch(r":?-{2,}:?", c.replace(" ", "")) for c in cells if c)


# ---------- 解析 ----------
def parse_markdown_tables(path):
    """解析全文所有用例表（容忍多张表、中间夹标题/说明）。

    返回 (tables, text)；tables 每项 {"header": [...], "rows": [(真实行号, cells)]}
    """
    text = Path(path).read_text(encoding="utf-8-sig")
    lines = text.splitlines()
    tables = []
    i, n = 0, len(lines)
    while i < n:
        line = lines[i]
        if "用例编号" in line and "|" in line:
            cells = _split_md_row(line)
            if sum(1 for c in cells if c in COLUMNS) >= 5:
                header = cells
                rows = []
                j = i + 1
                while j < n:
                    l = lines[j]
                    if not l.strip().startswith("|"):
                        break
                    cs = _split_md_row(l)
                    if _is_sep_row(cs) or not any(cs):
                        j += 1
                        continue
                    rows.append((j + 1, cs))     # 1-based 真实行号
                    j += 1
                tables.append({"header": header, "rows": rows})
                i = j
                continue
        i += 1
    return tables, text


def parse_markdown(path):
    """兼容旧接口：返回 (header, rows, text)，rows 为 cells 列表（不带行号）。"""
    tables, text = parse_markdown_tables(path)
    if not tables:
        return None, None, text
    return tables[0]["header"], [c for _, c in tables[0]["rows"]], text


def parse_rule_table(text):
    """解析规则覆盖映射表：返回 [(R编号, 章节, 对应用例文本, 声明用例数)]。"""
    rows = []
    for line in text.splitlines():
        s = line.strip()
        m = RULE_ROW_RE.match(s)
        if not m:
            continue
        cells = _split_md_row(s)
        if len(cells) < 5:
            continue
        cnt = cells[-1].replace("*", "").strip()
        if not re.fullmatch(r"\d+", cnt):
            continue
        rows.append((cells[0].strip(), cells[1].strip(), cells[-2].strip(), int(cnt)))
    return rows


def load_json_cases(path):
    data = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    if isinstance(data, dict):
        for key in ("cases", "testcases", "用例", "data"):
            if key in data and isinstance(data[key], list):
                data = data[key]
                break
    if not isinstance(data, list):
        raise ValueError("JSON 根元素必须是数组，或包含 cases 数组的对象")

    normalized = []
    for item in data:
        case = {}
        for std, aliases in ALIAS.items():
            for a in aliases:
                if a in item and item[a] not in (None, ""):
                    case[std] = str(item[a]).strip()
                    break
        normalized.append(case)
    return normalized


# ---------- 校验 ----------
def check_columns(header, rep, where="表头"):
    missing = [c for c in COLUMNS if c not in header]
    if missing:
        rep.err(where, "缺失列：" + "、".join(missing) + "（9 列标准不可增减）")
        return False
    extra = [c for c in header if c and c not in COLUMNS]
    if extra:
        rep.warn(where, "存在非标准列：" + "、".join(extra) + "（导出时忽略，但请确认不是漏改格式）")
    idx = [header.index(c) for c in COLUMNS]
    if idx != sorted(idx):
        rep.warn(where, "9 列顺序与标准不一致（建议按标准顺序，便于比对）")
    return True


def check_case(case, loc, rep):
    # 必填非空
    for col in COLUMNS:
        val = case.get(col, "")
        if col == "测试步骤":
            if not val:
                rep.err(loc, "测试步骤为空（协议/规则类必填；UI 类须写『由执行人按实际系统补充』）")
            continue
        if not val:
            rep.err(loc, f"{col} 为空")

    cid = case.get("用例编号", "")
    if cid and not ID_RE.match(cid):
        rep.err(loc, f"用例编号格式错误：{cid}（应为 TC_模块_功能_三位序号，如 TC_ITEM_ADD_001，不用场景后缀）")

    lvl = case.get("用例级别", "").upper()
    if lvl and lvl not in LEVELS:
        if lvl in {"1", "2", "3", "4"}:
            rep.err(loc, f"用例级别用了旧式数字 {lvl}，应改为 P{int(lvl) - 1}")
        else:
            rep.err(loc, f"用例级别非法：{lvl}（只能是 P0/P1/P2/P3）")

    risk = case.get("风险等级", "")
    if risk and risk not in RISKS:
        rep.err(loc, f"风险等级非法：{risk}（只能是 高/中/低）")

    ttype = case.get("测试类型", "")
    if ttype and ttype not in TEST_TYPES:
        rep.warn(loc, f"测试类型不在受控词表：{ttype}（建议用：{ '/'.join(sorted(TEST_TYPES)) }）")

    expected = case.get("预期结果", "")
    m = VAGUE_RE.search(expected)
    if m:
        rep.err(loc, f"预期结果含不可判定表述『{m.group(0)}』，需改为可观测结果（文案/状态码/数据状态）", soft=True)

    steps = case.get("测试步骤", "")
    if steps and ttype in PROTOCOL_TYPES and UI_PLACEHOLDER not in steps:
        if not PROTOCOL_HINT.search(steps):
            rep.err(loc, f"{ttype}的测试步骤必须写实（含 method+path 或 SQL），当前无法执行")

    for col, txt in (("测试步骤", steps), ("预期结果", expected)):
        check_yesno_text(txt, f"{loc}·{col}", rep)
    check_generic_observe(steps, f"{loc}·测试步骤", rep)
    check_pairing(steps, expected, loc, rep)

    title = case.get("测试标题", "")
    if title and re.search(r"^(测试|验证)", title) and len(title) <= 6:
        rep.warn(loc, f"测试标题过于笼统：{title}")
    check_title(title, loc, rep)

    return lvl


def check_pairing(steps_cell, expected_cell, loc, rep):
    """步骤与预期必须 1:1 逐条对应，且逐条带序号。

    禅道导入时预期按序号与步骤配对：预期多一条会串位，少一条会有步骤没有结论。
    UI 类步骤写「由执行人按实际系统补充」的不做条数比对。
    """
    steps = split_items(steps_cell)
    exps = split_items(expected_cell)
    if not steps or any(UI_PLACEHOLDER in s for s in steps):
        return
    if len(steps) != len(exps):
        rep.err(loc, f"步骤 {len(steps)} 条 vs 预期 {len(exps)} 条，未 1:1 对应："
                     f"缺结论的步骤补观察点，多余预期并入对应步骤（禅道按序号配对，条数不符会导入错位）",
                soft=True)
        return
    for name, items in (("测试步骤", steps), ("预期结果", exps)):
        for k, it in enumerate(items, 1):
            if not re.match(rf"^\s*{k}\s*[.、．)）]", it):
                rep.warn(loc, f"{name}第 {k} 条未按「{k}.」编号：{it[:24]}")
                break


def check_generic_observe(text, where, rep):
    """步骤里的『查看/核对 + 文案/内容/信息/提示』：观察对象没有指代，执行人不知道看哪儿。

    只在泛指词恰好收尾（后面紧跟分隔符或行尾）时提示——像「查看基本信息下方小字」
    这种带具体区块名与元素的写法不算违规。
    判定细则见 references/用例规范.md 铁律 6。
    """
    m = GENERIC_OBSERVE_RE.search(text or "")
    if m:
        rep.err(where, f"观察对象过于笼统『{m.group(0)}』：补上界面位置或元素类型"
                       f"（如『查看保存按钮下方的红色错误提示』），具体值留给预期列", soft=True)


def check_yesno_text(text, where, rep):
    """步骤/预期中的『是否…』是待判定措辞：执行人不知道正确答案，无法复现结果。

    步骤只写动作，判定必须落到预期结果列并给出具体期望。
    """
    masked = YESNO_FIELD_RE.sub("<FIELD>", text)
    m = YESNO_RE.search(masked)
    if m:
        rep.err(where, f"含待判定措辞『{m.group(0)}』：步骤只写动作，"
                       f"判定写到预期结果列并给出具体期望", soft=True)


def title_len(t):
    """标题字数：中文字符逐个计，连续英文/数字串算 1 个词。"""
    return len(re.findall(r"[\u4e00-\u9fff]|[A-Za-z0-9][A-Za-z0-9_.+-]*", t))


def check_title(title, where, rep):
    """单条标题的硬检查：长度 / 期望值 / 双焦点。"""
    if not title:
        return
    n = title_len(title)
    if n > TITLE_HARD_MAX:
        rep.err(where, f"测试标题过长（{n} 词，硬上限 {TITLE_HARD_MAX}）：{title}"
                       f"｜多半是把预期结果或第二个验证点写进了标题，用概括术语重写，不要删字凑长度")
    elif n > TITLE_SOFT_MAX:
        rep.warn(where, f"测试标题偏长（{n} 词，建议 ≤{TITLE_SOFT_MAX}）：{title}")

    m = TITLE_EXPECT_RE.search(title)
    if m:
        rep.err(where, f"测试标题含期望值『{m.group(0)}』：{title}"
                       f"｜期望值归『预期结果』列，标题只留验证焦点")

    if TITLE_MULTI_FOCUS.search(title):
        rep.warn(where, f"测试标题疑似双焦点：{title}｜保留一个焦点，其余断言下沉到预期结果")


def check_title_batch(cases, rep):
    """批量标题检查：同前缀堆砌、中英数缺空格、重复标题。"""
    groups, nospace, titles = {}, [], {}
    for i, c in enumerate(cases, 1):
        t = c.get("测试标题", "")
        loc = c.get("_loc", f"第{i}条")
        if len(t) >= 4:
            groups.setdefault(t[:4], []).append((loc, t))
        if t and TITLE_MIX_RE.search(t):
            nospace.append((loc, t))
        key = re.sub(r"[\s，。、；：:,.·\-—_/]", "", t)
        if key:
            titles.setdefault(key, []).append(loc)

    for prefix, items in groups.items():
        if len(items) < TITLE_PREFIX_MIN:
            continue
        # 同一字段名开头本身是正常的（一个字段多条用例）；
        # 只有「同前缀 + 普遍偏长」才说明差异化焦点被埋在长句里
        longs = [t for _, t in items if title_len(t) > TITLE_SOFT_MAX - 2]
        if len(longs) < 2:
            continue
        rep.warn("标题", f"{len(items)} 条标题以『{prefix}』开头且多数偏长"
                         f"（{'、'.join(loc for loc, _ in items)}），差异化焦点被埋没，建议改用概括术语重写")

    if nospace:
        shown = "、".join(loc for loc, _ in nospace[:5])
        more = "" if len(nospace) <= 5 else f" 等 {len(nospace)} 条"
        rep.warn("标题", f"{len(nospace)} 条标题中英文/数字之间缺空格（{shown}{more}），"
                         f"应统一为『超 3000 ms』式写法")

    for key, locs in titles.items():
        if len(locs) > 1:
            rep.warn("标题", f"{len(locs)} 条用例标题重复（{'、'.join(locs)}）："
                             f"「{key[:24]}」——若断言焦点不同请改写标题，若完全相同请删重复")


def check_quota(levels, rep, no_quota, total=None):
    total = total or len(levels)
    if total == 0:
        return
    counts = {k: levels.count(k) for k in LEVELS}
    invalid = total - len(levels)
    dist = {k: (counts[k] / total * 100) for k in LEVELS}
    rep.info(f"级别分布：总数 {total} ｜ " + " ｜ ".join(f"{k} {counts[k]} ({dist[k]:.0f}%)" for k in LEVELS))
    if invalid:
        rep.info(f"其中 {invalid} 条级别非法，已单独报错，未计入分布")

    if total < MIN_TOTAL_FOR_QUOTA:
        rep.info(f"用例数 {total} < {MIN_TOTAL_FOR_QUOTA}，配额不适用（小规模集，按每维至少 1 条覆盖）")
        return

    if no_quota:
        rep.info("已指定 --no-quota，跳过配额校验")
        return

    for k, (_, upper) in QUOTA.items():
        if dist[k] / 100 > upper + 1e-9:
            rep.warn("配额", f"{k} 占 {dist[k]:.0f}%，超过建议上限 {upper * 100:.0f}%（业务高风险可接受，但需在自评审报告说明理由）")
    if dist["P0"] + dist["P1"] < P01_FLOOR * 100 - 1e-9:
        rep.err("配额", f"P0+P1 仅 {dist['P0'] + dist['P1']:.0f}%，低于下限 60%：核心与主要功能覆盖不足，请补用例而非改级别")
    if counts["P0"] == 0:
        rep.err("配额", "没有任何 P0 用例：核心链路未被识别")


PLACEHOLDER_REFS = {"", "—", "-", "/", "无", "待补", "待补文档", "N/A", "n/a"}


def build_short_index(ids):
    """建立短名索引：支持 `ENTER_001`（功能_序号）与 `AAA_ADD_001`（模块_功能_序号）两种简写。"""
    idx = {}
    for cid in ids:
        parts = cid.split("_")
        if len(parts) >= 4:
            idx.setdefault("_".join(parts[1:]), []).append(cid)      # 去掉 TC_ 前缀
        if len(parts) >= 3:
            idx.setdefault("_".join(parts[-2:]), []).append(cid)     # 只留功能_序号
    return idx


def resolve_refs(refs_text, ids, short_idx):
    """解析映射表「对应用例」列。返回 (命中编号集合, 无法解析的 token 列表)。"""
    hit, bad = set(), []
    tokens = [t.strip("* ") for t in re.split(r"[、,，;；/\s]+", refs_text.replace("*", "")) if t.strip("* ")]
    for tok in tokens:
        if tok in PLACEHOLDER_REFS:
            continue
        if tok in ids:
            hit.add(tok)
            continue
        m = REF_RANGE_RE.match(tok)
        if m:
            pre, a, pre2, b = m.group(1), int(m.group(2)), m.group(3) or m.group(1), int(m.group(4))
            expanded = [f"{pre}_{n:03d}" for n in range(a, b + 1)]
            if pre2 != pre:
                bad.append(tok)
                continue
            miss = [e for e in expanded if not short_idx.get(e)]
            if miss:
                bad.append(tok)
                continue
            for e in expanded:
                hit.update(short_idx[e])
            continue
        m = REF_SHORT_RE.match(tok)
        if short_idx.get(tok):          # 兼容 ENTER_001 与 AAA_ADD_001 两种简写
            hit.update(short_idx[tok])
            continue
        bad.append(tok)
    return hit, bad


def check_rule_mapping(text, cases, rep):
    """规则覆盖映射的三类红灯：规则无用例 / 用例数不符 / 用例无规则。"""
    rows = parse_rule_table(text)
    if not rows:
        rep.warn("映射", "未发现「规则覆盖映射表」（| R1 | 章节 | 摘要 | 类型 | 对应用例 | 用例数 |）"
                         "：硬约束要求交付件必须带映射，且阶段 3 的三类红灯无法机检")
        return

    ids = {c.get("用例编号", "") for c in cases if c.get("用例编号")}
    short_idx = build_short_index(ids)
    referenced = set()
    for rid, _section, refs, declared in rows:
        hit, bad = resolve_refs(refs, ids, short_idx)
        if bad:
            rep.err("映射", f"{rid} 的「对应用例」无法解析：{'、'.join(bad[:4])}"
                            f"（请写完整编号 TC_模块_功能_001，或 ENTER_001 式短名与 ENTER_001~ENTER_005 区间）")
        if not hit:
            rep.err("映射", f"{rid} 没有对应用例（规则无用例红灯）：补用例，或明确标注「待补文档 + 原因」")
            continue
        if len(hit) != declared:
            rep.err("映射", f"{rid} 声明 {declared} 条用例，实际解析出 {len(hit)} 条："
                            f"「用例数」列必须与实际一致，否则覆盖率不可信")
        referenced |= hit

    orphans = sorted(ids - referenced)
    if orphans:
        shown = "、".join(orphans[:6])
        more = "" if len(orphans) <= 6 else f" 等 {len(orphans)} 条"
        rep.warn("映射", f"{len(orphans)} 条用例未被任何规则引用（{shown}{more}）："
                         f"补 PRD 依据，或转入《假设清单》并在映射表标注来源")
    rep.info(f"规则映射：{len(rows)} 条规则 ｜ 引用用例 {len(referenced)} 条 ｜ 未引用 {len(orphans)} 条")


def _extract_enum_branches(summary):
    """从规则摘要提取枚举分支名。只认斜杠并列与 × 组合，纯数字枚举（券类型 1/2/3）不算。"""
    branches = set()
    for m in ENUM_SLASH_RE.finditer(summary):
        for tok in re.split(r"\s*/\s*", m.group(0)):
            tok = tok.strip()
            if tok and not tok.isdigit():
                branches.add(tok)
    for m in ENUM_CROSS_RE.finditer(summary):
        for tok in m.groups():
            tok = tok.strip()
            if tok and not tok.isdigit():
                branches.add(tok)
    return branches


def check_enum_completeness(text, cases, rep):
    """第 28 项（铁律 8 的泛化）：规则内枚举分支必须逐支有用例，禁止一条规则只覆盖一个分支。

    只检查带明确组合信号的规则（N选1 / 不得与…重复 / 各自 / 分别 / 互斥 / 任选 / 至少一个），
    且摘要里能提取到 ≥2 个非数字分支名；纯描述性枚举（如「含 A/B/C 列表」）不查，避免误报。
    级别 WARN：属语义提示，人工确认后可在自评审报告说明豁免。
    """
    rows = parse_rule_table(text)
    if not rows:
        return
    ids = {c.get("用例编号", "") for c in cases if c.get("用例编号")}
    short_idx = build_short_index(ids)
    case_blob = {}
    for c in cases:
        cid = c.get("用例编号", "")
        if cid:
            case_blob[cid] = " ".join(c.get(k, "") for k in
                                      ("测试标题", "预置条件", "测试步骤", "预期结果"))

    checked = 0
    for rid, _section, summary, _declared, refs in \
            [(r[0], r[1], _rule_summary(text, r[0]), r[3], r[2]) for r in rows]:
        if not ENUM_SIGNAL_RE.search(summary) or STRUCT_WORD_RE.search(summary):
            continue
        branches = _extract_enum_branches(summary)
        if len(branches) < 2:
            continue
        hit, _bad = resolve_refs(refs, ids, short_idx)
        blob = " ".join(case_blob.get(cid, "") for cid in hit)
        missing = sorted(b for b in branches if b not in blob)
        checked += 1
        if missing:
            rep.warn("枚举完备", f"{rid} 摘要含 {len(branches)} 个枚举分支，但对应用例只覆盖到部分："
                                 f"缺「{'、'.join(missing)}」——按铁律 8/16 逐支补用例，"
                                 f"或补《枚举分支矩阵》逐格标注用例编号后在自评审报告说明")
    if checked:
        rep.info(f"枚举完备性：扫描 {checked} 条含组合信号的规则分支")


def _rule_summary(text, rid):
    """从规则映射表原文取指定 R 编号的摘要列。"""
    prefix = f"| {rid} |"
    for line in text.splitlines():
        if line.strip().startswith(prefix):
            cells = _split_md_row(line.strip())
            if len(cells) >= 4:
                return cells[2]
    return ""


def check_stage1_gate(text, rep):
    """第 29 项：阶段一门禁（阻塞问题未答复时，用例表不该存在）。

    只认「表里有未答阻塞项」这一种硬错：
      - 《需求补充确认单》存在待答复行 -> ERROR
      - 《需求评审报告》阻塞问题表里的编号未在确认单中答复 -> ERROR
    两表都不存在时只给 INFO，避免把纯用例文件的回归测试判死。
    """
    try:
        import sys as _sys
        from pathlib import Path as _Path
        _sys.path.insert(0, str(_Path(__file__).resolve().parent))
        from gate_check import collect_blocking, parse_tables
    except Exception as e:
        rep.info(f"阶段一门禁：未加载 gate_check.py（{e}），跳过机检")
        return

    tables = parse_tables(text)
    has_confirm = any("确认结论" in " ".join(h) for h, _r, _l, _c in tables)
    has_block = any(("阻塞" in " ".join(h) or "阻塞" in c) and "问题" in " ".join(h)
                    for h, _r, _l, c in tables)
    if not has_confirm and not has_block:
        rep.info("阶段一门禁：本文件未带《需求补充确认单》与阻塞问题表，跳过机检（如已随报告单独交付可忽略）")
        return

    _rows, blockers, reasons = collect_blocking(text, allow_assumption=False)
    for r in reasons:
        rep.err("门禁", f"阶段一未放行：{r}")
    if blockers:
        shown = "；".join(blockers[:4])
        more = "" if len(blockers) <= 4 else f" 等 {len(blockers)} 条"
        rep.err("门禁", f"阶段一未放行：存在 {len(blockers)} 条未答复阻塞问题（{shown}{more}）——"
                        f"按阶段门禁第 4 项，阻塞未答且未授权时应停在阶段一，只交四份过程文档，"
                        f"不得产出用例表。先答复并填「已确认」，或明确授权按假设推进后重跑 "
                        f"gate_check.py --allow-assumption")
    else:
        rep.info("阶段一门禁：阻塞问题已全部答复或已授权按假设推进")


def check_cross_refs(cases, rep):
    """用例内交叉引用（「明细见 TC_XXX」）指向的编号必须真实存在。"""
    ids = {c.get("用例编号", "") for c in cases if c.get("用例编号")}
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        for col in ("预置条件", "测试步骤", "预期结果", "测试标题"):
            for ref in ID_TOKEN_RE.findall(c.get(col, "")):
                if ref not in ids:
                    rep.err(loc, f"{col} 引用了不存在的用例编号：{ref}（交叉引用必须指向本批真实用例）")


TYPE_ROW_RE = re.compile(r"^\|\s*(D\d+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|")
STRING_HINT = ("字符串", "string", "字符", "文本", "GUID", "编码")
INT_HINT = ("整数", "int", "long", "数值型整数")


def _field_types(text):
    """从《测试数据基线》D 表解析 字段名 -> 声明类型（用于判断空值样本是否用错类型）。"""
    out = {}
    for line in text.splitlines():
        m = TYPE_ROW_RE.match(line.strip())
        if not m:
            continue
        field, typ = m.group(2), m.group(3)
        for name in re.split(r"[、/,（(]|等", field):
            name = name.strip()
            if name and len(name) <= 20:
                out[name] = typ
    return out


def check_null_triad(cases, rep, text=""):
    """空值样本按字段类型取（铁律 8）：string 用空字符，int 用 null。

    两件事：
    - ERROR：string 字段被传 null（该类型应测空字符 / 纯空格）
    - WARN ：整批接口用例里 string 空字符与 int 的 null 至少各出现一次
    """
    types = _field_types(text)
    api = [c for c in cases if c.get("测试类型") in PROTOCOL_TYPES]
    if not api:
        return

    # 1) string 字段传 null -> 类型用错
    if types:
        for i, c in enumerate(cases, 1):
            loc = c.get("_loc", f"第{i}条")
            cid = c.get("用例编号", "") or loc
            blob = " ".join(c.get(k, "") for k in ("预置条件", "测试步骤", "预期结果"))
            for field, typ in types.items():
                if not any(h in typ for h in STRING_HINT):
                    continue
                if re.search(rf'["“]?{re.escape(field)}["”]?\s*[:：=为]\s*null|{re.escape(field)}\s*为\s*null', blob, re.I):
                    rep.err(loc, f"{cid} 对 string 字段「{field}」传了 null —— 该类型的空值是空字符 \"\" / 纯空格 / 首尾空格，"
                                 f"null 属字段缺失语义（铁律 8 / §2.5 空值样本表）")
    else:
        rep.info("空值类型：未解析到《测试数据基线》字段类型列，跳过 string/null 类型校验")

    # 2) 空值样本覆盖度
    blob = " ".join((c.get("预置条件", "") + " " + c.get("测试步骤", "") + " " + c.get("预期结果", ""))
                    for c in cases)
    has_empty_str = ('""' in blob) or ("空字符" in blob) or ("空串" in blob) or ('""' in blob)
    has_space = ("空格" in blob) or ("\u3000" in blob)
    has_null = bool(re.search(r"\bnull\b|空值", blob, re.I))
    missing = []
    if not has_empty_str:
        missing.append("string 空字符")
    if not has_space:
        missing.append("纯空格/首尾空格")
    if types and any(any(h in t for h in INT_HINT) for t in types.values()) and not has_null:
        missing.append("int 的 null")
    if missing:
        rep.warn("空值", f"存在 {len(api)} 条接口/数据类用例，但未见 {'、'.join(missing)} 样本："
                         f"按字段类型取空值，string 测空字符、int 测 null（铁律 8）")


def check_whitespace_storage(cases, rep, doc_text=""):
    """非法入参（铁律 10）：需求有校验描述时，预期默认是「调用失败」。

    两类提示：
    - ERROR：预期写成"接受/成功"却没有豁免依据 -> 把实现妥协当成预期
    - WARN ：预期是拒绝，但没写"无落库"断言 -> 校验失败也可能部分写入
    """
    hit = 0
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        blob = " ".join(c.get(k, "") for k in ("测试标题", "预置条件", "测试步骤", "预期结果"))
        if not INVALID_INPUT_RE.search(blob):
            continue
        if not VALIDATION_HINT_RE.search(blob):
            continue          # 只是文案/展示里提到空格或特殊符号，不是入参校验用例
        hit += 1
        exp = c.get("预期结果", "")
        exempt = bool(EXEMPT_RE.search(blob))
        cid = c.get("用例编号", "") or loc

        if _has_accept_wording(exp) and not exempt:
            rep.err(loc, f"{cid} 涉及空格/特殊字符/空入参，但预期写成「接受/成功」——"
                         f"需求已有校验描述时默认预期为「调用失败」；若需求明文允许自动过滤，"
                         f"须在用例里标「⚠️豁免」并注明需求章节（铁律 10 / §2.5）", soft=True)
        elif (not exempt and not _is_query_api(doc_text)
              and not DB_CHECK_RE.search(exp) and not NO_WRITE_HINT_RE.search(exp)):
            rep.warn(loc, f"{cid} 是非法入参用例，但预期没有「无落库」断言——"
                          f"返回失败不等于没写库（事务未回滚 / 部分写入），补记录数不变或字段未写入")

    if hit == 0:
        api = [c for c in cases if c.get("测试类型") in PROTOCOL_TYPES]
        if api:
            rep.warn("非法入参", f"存在 {len(api)} 条接口/数据类用例，但未见空格 / 特殊字符 / 空入参场景"
                                f"——铁律 10 要求空格按前 / 后 / 中三个位置各成一条，默认预期为调用失败")


TRACE_RE = re.compile(r"⚠️\s*假设|见评审\s*Q\d+|见假设\s*A\d+|见\s*A\d+(?=[）)，,。\s]|$)|按流程图|原文|已确认）")
EXPLAIN_RE = re.compile(r"证明|即表示|从而|以此说明|说明了")
NEG_ONLY_RE = re.compile(r"^\s*(?:\d+[.、]\s*)?(?:不触发|无拦截|未拦截|无截断|不会|不重复|无影响|无异常|没有拦截|不存在拦截)")
DISCARD_ORDER_RE = re.compile(r"被截掉|被裁剪|被过滤掉|被丢弃|已截断")
ORDER_WORD_RE = re.compile(r"排在|末位|位置|次序|顺序")
PLACEHOLDER_RE = re.compile(r"多券|若干|不同两张|不同三张|各一张|各两张|多种类型|等类型|干扰券")
SOURCE_HINT_RE = re.compile(r"【D\d+】|数据库|表|mock|Mock|配置|后台|接口|SQL|脚本|页面|活动表|优惠券库")

# 规则内枚举分支完备性（第 28 项）：只识别「明确组合信号」的规则，避免把普通列举误判为组合。
ENUM_SIGNAL_RE = re.compile(r"\d\s*选\s*1|(?:不得|与).{0,24}?重复|互斥|各自|分别|任选|至少.{0,3}一")
STRUCT_WORD_RE = re.compile(r"含.{0,12}列表|包括|枚举如下|取值为")
# 中文分支固定为 2-3 字常见维度词，避免把「货号与小时达」「半日达重复时」这类上下文粘进来
ENUM_ZH_TOKEN = r"(?:小时达|半日达|自营凭证|凭证|线上|线下|全场|范围限定|当日|次日)"
ENUM_SLASH_RE = re.compile(r"[A-Za-z][A-Za-z0-9_]{1,}(?:\s*/\s*[A-Za-z][A-Za-z0-9_]{1,})+"
                           r"|" + ENUM_ZH_TOKEN + r"(?:\s*/\s*" + ENUM_ZH_TOKEN + r")+")
ENUM_CROSS_RE = re.compile(r"(" + ENUM_ZH_TOKEN + r")\s*[×x与]\s*(" + ENUM_ZH_TOKEN + r")")


def check_expected_purity(cases, rep):
    """铁律 12：预期列只写可观测结论，禁溯源/假设标注与解释词。"""
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        cid = c.get("用例编号", "") or loc
        exp = c.get("预期结果", "")
        m = TRACE_RE.search(exp)
        if m:
            rep.err(loc, f"{cid} 预期里混入溯源/假设标注「{m.group(0)}」——预期只写确认后的字段值与数量，"
                         f"假设登记到《需求评审报告》（铁律 12）")
        m2 = EXPLAIN_RE.search(exp)
        if m2:
            rep.err(loc, f"{cid} 预期含解释性表述「{m2.group(0)}」——预期要给序号与字段值，"
                         f"解释放到标题里（铁律 12）")


def check_negative_only(cases, rep):
    """铁律 13：禁纯否定式预期，每步都要有正向断言或替代证据。"""
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        cid = c.get("用例编号", "") or loc
        raw = [x.strip() for x in re.split(r"<br\s*/?>|\n", c.get("预期结果", "")) if x.strip()]
        hits = []
        for idx, x in enumerate(raw, 1):
            # 先剥掉「2.」这类序号，否则序号里的数字会被当成"已给数值证据"而漏检
            body = re.sub(r"^\s*\d+\s*[.、]\s*", "", x)
            if NEG_ONLY_RE.match(body) and not re.search(r"=\s*\"?|\d", body):
                hits.append((idx, body))
        if hits:
            idx, sample = hits[0]
            rep.err(loc, f"{cid} 的第 {idx} 条预期只有否定句「{sample[:24]}」——否定句没有观察对象，"
                         f"改成正向断言（值/条数/结构/日志命中数）（铁律 13）")


def check_assert_existence(cases, rep):
    """铁律 14：被过滤/截断/去重的数据只能断言「不存在」，不能断言其顺序或字段。"""
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        cid = c.get("用例编号", "") or loc
        exp = c.get("预期结果", "")
        if DISCARD_ORDER_RE.search(exp) and ORDER_WORD_RE.search(exp):
            rep.err(loc, f"{cid} 断言了已被丢弃数据的排序位置「{DISCARD_ORDER_RE.search(exp).group(0)}…」——"
                         f"被截断/过滤的数据不存在于响应，只能断言「条数」或「该 ID 不在返回中」（铁律 14）")


def check_complexity(text, rep):
    """30. 测试点复杂度评价（机制 v3.7）：高复杂度测试点（评分 5+）须附方法产出记录与对应用例。

    解析含「复杂度评分」列的测试点清单表：
    - 评分 ≥5 的测试点：方法产出记录为空 → ERROR；用例编号为空 → ERROR
    - 评分 <5 或清单无该列：跳过（机制未启用时不误伤旧格式用例集）
    """
    lines = text.splitlines()
    header_idx = None
    for i, ln in enumerate(lines):
        if ln.startswith("|") and "复杂度评分" in ln:
            header_idx = i
            break
    if header_idx is None:
        rep.info("复杂度评价：测试点清单无「复杂度评分」列，第 30 项跳过（机制未启用）")
        return
    headers = [c.strip() for c in lines[header_idx].strip("|").split("|")]
    idx_score = headers.index("复杂度评分") if "复杂度评分" in headers else -1
    idx_record = headers.index("方法产出记录") if "方法产出记录" in headers else -1
    idx_case = headers.index("用例编号") if "用例编号" in headers else -1
    bad = []
    for ln in lines[header_idx + 1:]:
        s = ln.strip()
        if not (s.startswith("|") and s.endswith("|") and s.count("|") >= 3):
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if idx_score < 0 or idx_score >= len(cells):
            continue
        m = re.search(r"(\d+)", cells[idx_score])
        if not m:
            continue
        score = int(m.group(1))
        if score < 5:
            continue
        tp = cells[0] if cells else "?"
        record = cells[idx_record].strip() if idx_record >= 0 and idx_record < len(cells) else ""
        case_no = cells[idx_case].strip() if idx_case >= 0 and idx_case < len(cells) else ""
        if not record or record in ("—", "-", ""):
            bad.append(f"{tp}（评分{score}，缺方法产出记录）")
        if not case_no or case_no in ("—", "-", ""):
            bad.append(f"{tp}（评分{score}，缺用例编号）")
    if bad:
        head = "；".join(bad[:5])
        more = f"，另 {len(bad) - 5} 处" if len(bad) > 5 else ""
        rep.err("复杂度评价", f"{len(bad)} 处高复杂度测试点未附方法产出/用例编号——{head}{more}（机制 v3.7）")
    else:
        rep.info("复杂度评价：高复杂度测试点全部附方法产出记录与用例编号")


def check_placeholder(cases, rep):
    """铁律 16：比较/排序类必须给具体值，禁占位描述。"""
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        cid = c.get("用例编号", "") or loc
        blob = c.get("测试标题", "") + " " + c.get("预置条件", "")
        m = PLACEHOLDER_RE.search(blob)
        if m:
            rep.err(loc, f"{cid} 用占位描述「{m.group(0)}」代替具体数据——比较/排序类要给全 activityId、"
                         f"券类型、门槛、面额，并按相邻优先级拆条（铁律 16）")


def check_preset_constructible(cases, rep):
    """铁律 15：接口/数据类用例的预置必须能说出「在哪张表/哪个配置/mock 造」。

    只查接口类——业务流程/UI 用例的预置常是业务状态描述（"存在符合条件的入仓申请"），
    这类由人工判断，机器扫会刷屏。结果汇总成一条 INFO，不逐条打 WARN。
    """
    bad = []
    for i, c in enumerate(cases, 1):
        if c.get("测试类型") not in PROTOCOL_TYPES:
            continue
        cid = c.get("用例编号", "") or c.get("_loc", f"第{i}条")
        pre = c.get("预置条件", "").strip()
        if not pre or pre in ("无", "-", "—"):
            bad.append(f"{cid}（预置为空）")
            continue
        parts = [x.strip() for x in re.split(r"[；;]", pre) if x.strip()]
        miss = [x for x in parts if not SOURCE_HINT_RE.search(x)]
        if miss:
            bad.append(f"{cid}（{miss[0][:20]}）")
    if bad:
        head = "；".join(bad[:5])
        more = f"，另 {len(bad) - 5} 条" if len(bad) > 5 else ""
        rep.info(f"预置可构造性：{len(bad)} 条接口用例的预置未写明数据来源（表/配置/mock）——{head}{more}；"
                 f"执行前需补齐，否则用例不可造数（铁律 15）")


def _api_path(text):
    m = re.search(r"接口[:：]\s*(?:GET|POST|PUT|DELETE)?\s*(/\S+)", text)
    return m.group(1).lower() if m else ""


def _is_query_api(text):
    """查询类/计算类判定：路径含 query/validate/list/get/search/check/detail 且不含写操作词。"""
    path = _api_path(text)
    query_sig = any(w in path for w in ("query", "validate", "list", "get", "search", "check", "detail"))
    write_sig = any(w in path for w in ("save", "add", "update", "submit", "confirm", "create", "insert"))
    return bool(query_sig and not write_sig)


def check_query_db_assert(text, cases, rep):
    """铁律 10：查询类/计算类业务不写「无落库」断言（噪音）。"""
    if not _is_query_api(text):
        return
    path = _api_path(text)
    for i, c in enumerate(cases, 1):
        if re.search(r"无落库|不影响数据库|不写入数据库|无数据写入", c.get("预期结果", "")):
            loc = c.get("_loc", f"第{i}条")
            cid = c.get("用例编号", "") or loc
            rep.warn(loc, f"{cid} 属查询类接口（{path}），预期却写了「无落库」——查询类不写库，"
                          f"该断言是噪音，删掉后断言拦截码与返回结构即可（铁律 10）")


UNDECIDABLE_RE = re.compile(r"方向一致|与.{0,12}规则.{0,4}一致|符合.{0,10}规则|按.{0,12}规则(?:过滤|校验|处理|展示)")
JARGON_TITLE_RE = re.compile(r"分桶|挂载|透传|打标逻辑|埋点")


def check_undecidable(cases, rep, text=""):
    """铁律 17：PRD 原句搬运导致预期不可判定，或标题使用实现黑话。

    - ERROR：预期出现"方向一致 / 符合…规则 / 按…规则过滤"这类没有观察对象的表述
    - WARN ：标题使用分桶/挂载/透传等内部实现词，执行人看不懂业务行为
    """
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        cid = c.get("用例编号", "") or loc
        exp = c.get("预期结果", "")
        m = UNDECIDABLE_RE.search(exp)
        if m:
            rep.err(loc, f"{cid} 预期「{m.group(0)}」不可判定——这是 PRD 原句搬运，执行人无法判断"
                         f"\"一致\"是哪一致。转译成「哪个列表 / 哪个字段 / 什么值 / 几条」（铁律 17）")
        t = c.get("测试标题", "")
        m2 = JARGON_TITLE_RE.search(t)
        if m2:
            rep.warn(loc, f"{cid} 标题「{m2.group(0)}」是实现黑话——改成业务行为描述，"
                          f"如「三渠道货号各返回本渠道券」而不是「三渠道券分桶挂载」（铁律 17）")

    # 文档级：有比较类用例却没有变量控制表
    cmp_cases = [c for c in cases if re.search(r"优先于|高于|排前|先于", c.get("测试标题", ""))]
    if cmp_cases and "变量控制表" not in text:
        rep.info(f"比较/排序类：{len(cmp_cases)} 条比较用例，但文档里没有《变量控制表》——"
                 f"建议列一张（用例/被证规则/对象A/对象B/相等的维度/反向的维度），"
                 f"否则审阅人要反推造数意图（铁律 16）")


def check_data_refs(text, cases, rep):
    """测试数据编号（阶段 1 ④ 数据画像）：用例引用的【Dxx】必须能在基线表里找到。"""
    defined = set(DATA_DEF_RE.findall(text))
    refs = {}
    for i, c in enumerate(cases, 1):
        cid = c.get("用例编号", "") or c.get("_loc", f"第{i}条")
        blob = " ".join(c.get(k, "") for k in ("预置条件", "测试步骤", "预期结果"))
        for d in DATA_REF_RE.findall(blob):
            refs.setdefault(d, []).append(cid)

    if refs and not defined:
        rep.err("数据基线", "用例引用了【Dxx】数据编号，但文件里没有《测试数据基线》表"
                          "（形如 `| D01 | 字段 | 类型 | …`）——引用无出处，执行人查不到对应数据")
        return
    for d in sorted(set(refs) - defined):
        rep.err("数据基线", f"引用了未定义的数据编号【{d}】（涉及 {'、'.join(refs[d][:3])}）"
                          f"——基线表里没有这条数据，预置条件无法复现")
    if defined and not refs:
        rep.info(f"数据基线：已定义 {len(defined)} 条数据编号，但没有用例引用——"
                 f"预置条件建议写成【D01】形式，便于执行人按编号造数")


def check_updown(text, cases, rep):
    """上下游覆盖（铁律 11）：先看具体用例有无兜底痕迹，再看整体是否涉及上下游。"""
    suspects = []
    for i, c in enumerate(cases, 1):
        blob = " ".join(c.get(k, "") for k in ("预置条件", "测试步骤", "预期结果"))
        if UPSTREAM_FAIL_RE.search(blob) and UPSTREAM_SRC_RE.search(blob):
            if not UPDOWN_FALLBACK_RE.search(c.get("预期结果", "")):
                suspects.append(c.get("用例编号", "") or c.get("_loc", f"第{i}条"))
    if suspects:
        rep.info(f"上下游：{'、'.join(suspects[:5])}{' 等' if len(suspects) > 5 else ''} 涉及上游异常，"
                 f"但预期未见兜底痕迹（提示文案/默认值/告警/记录数不变）——确认是否漏了兜底断言")
        return
    if not UPDOWN_WORD_RE.search(text):
        rep.info("上下游：全文未见上游/下游/兜底/降级等表述——若功能有外部数据读取或对外产出，"
                 "须补「上游异常兜底」与「下游结果验证」用例（§2.6 / 铁律 11）；纯本地计算可忽略")


def check_review_artifacts(text, rep):
    """阶段 1 交付物：需求评审报告、测试数据基线必须存在（仅 .md 检查）。"""
    if not REVIEW_SEC_RE.search(text):
        rep.info("需求评审报告：文件中没有《需求评审报告》章节——阶段 1 要求必须产出"
                 "（自答记录 + 问题清单 + 上下游梳理 + 评审结论），缺它视为阶段 1 未执行")
    if not DATA_SEC_RE.search(text):
        rep.info("测试数据基线：文件中没有《测试数据基线》/数据画像章节——先画像再写用例，"
                 "否则边界与非法样本只能靠执行人现编（阶段 1 ④）")


def check_text_absolute(cases, rep):
    """绝对化措辞：只扫用例单元格，避免误伤文件说明与自评审正文。"""
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        for col in COLUMNS:
            val = c.get(col, "")
            for w in ABSOLUTE_WORDS:
                if w in val:
                    rep.err(loc, f"{col} 出现绝对化措辞『{w}』，须改为带口径表述"
                                 f"（如『基于 12 个功能点，覆盖 12 个』）")


# ---------- 主流程 ----------
def main():
    ap = argparse.ArgumentParser(description="测试用例机器校验（29 项：结构/措辞/标题/追溯/空白/数据/预期质量/上下游/转译/枚举完备/阶段门禁）")
    ap.add_argument("file", help="用例文件（.md 或 .json）")
    ap.add_argument("--no-quota", action="store_true", help="跳过级别配额校验（小规模用例集）")
    ap.add_argument("--lenient", action="store_true", help="措辞类与配对类错误降级为提示（评审存量用例时用）")
    ap.add_argument("--json", action="store_true", help="以 JSON 输出报告")
    args = ap.parse_args()

    p = Path(args.file)
    if not p.exists():
        print(f"[FAIL] 文件不存在: {p}", file=sys.stderr)
        return 1

    rep = Report(lenient=args.lenient)
    cases = []

    if p.suffix.lower() == ".json":
        try:
            cases = load_json_cases(p)
        except Exception as e:
            print(f"[FAIL] JSON 解析失败: {e}", file=sys.stderr)
            return 1
        full_text = p.read_text(encoding="utf-8-sig")
        for i, c in enumerate(cases, 1):
            c["_loc"] = f"第{i}条"
            miss = [col for col in COLUMNS if not c.get(col)]
            if miss:
                rep.err(c["_loc"], "缺字段：" + "、".join(miss))
    else:
        tables, _tbl_text = parse_markdown_tables(p)
        full_text = p.read_text(encoding="utf-8-sig")
        if not tables:
            rep.err("文件", "未找到用例表格（需含『用例编号』表头行）")
        else:
            rep.info(f"解析到 {len(tables)} 张用例表，共 {sum(len(t['rows']) for t in tables)} 行")
        for ti, table in enumerate(tables, 1):
            where = "表头" if len(tables) == 1 else f"表头（第{ti}张表）"
            if not check_columns(table["header"], rep, where):
                continue
            header = table["header"]
            for lineno, cells in table["rows"]:
                if len(cells) < len(COLUMNS):
                    cells = cells + [""] * (len(COLUMNS) - len(cells))
                case = {col: cells[header.index(col)].replace("<br/>", "\n").replace("<br>", "\n")
                        for col in COLUMNS if col in header}
                case["_loc"] = f"第{lineno}行"
                cases.append(case)

    levels = []
    seen = {}
    for i, c in enumerate(cases, 1):
        loc = c.get("_loc", f"第{i}条")
        lvl = check_case(c, loc, rep)
        if lvl in LEVELS:
            levels.append(lvl)
        cid = c.get("用例编号", "")
        if cid:
            if cid in seen:
                rep.err(loc, f"用例编号重复：{cid}（首次出现于{seen[cid]}）")
            else:
                seen[cid] = loc

    if cases:
        check_quota(levels, rep, args.no_quota, total=len(cases))
        check_text_absolute(cases, rep)
        check_title_batch(cases, rep)
        check_cross_refs(cases, rep)
        check_null_triad(cases, rep, full_text)
        check_whitespace_storage(cases, rep, full_text)
        check_expected_purity(cases, rep)
        check_negative_only(cases, rep)
        check_assert_existence(cases, rep)
        check_placeholder(cases, rep)
        check_complexity(full_text, rep)
        check_undecidable(cases, rep, full_text)
        check_preset_constructible(cases, rep)
        check_query_db_assert(full_text, cases, rep)
        if p.suffix.lower() != ".json":
            check_rule_mapping(full_text, cases, rep)
            check_enum_completeness(full_text, cases, rep)
            check_data_refs(full_text, cases, rep)
            check_updown(full_text, cases, rep)
            check_review_artifacts(full_text, rep)
            check_stage1_gate(full_text, rep)
        rep.info(f"用例总数：{len(cases)} ｜ 唯一编号：{len(seen)}")
    else:
        rep.err("文件", "未解析到任何用例数据")

    # ---------- 输出 ----------
    MAX_SHOW = 40
    if args.json:
        print(json.dumps({
            "passed": not rep.errors,
            "total": len(cases),
            "errors": [{"where": w, "message": m} for w, m in rep.errors],
            "warns": [{"where": w, "message": m} for w, m in rep.warns],
            "infos": rep.infos,
        }, ensure_ascii=False, indent=2))
    else:
        print("=" * 62)
        print("测试用例机器校验报告 v3.6.6（29 项）")
        print("=" * 62)
        for m in rep.infos:
            print(f"  [INFO] {m}")
        for w, m in rep.warns[:MAX_SHOW]:
            print(f"  [WARN] {w}：{m}")
        if len(rep.warns) > MAX_SHOW:
            print(f"  [WARN] …另有 {len(rep.warns) - MAX_SHOW} 条提示未显示")
        for w, m in rep.errors[:MAX_SHOW]:
            print(f"  [ERR ] {w}：{m}")
        if len(rep.errors) > MAX_SHOW:
            print(f"  [ERR ] …另有 {len(rep.errors) - MAX_SHOW} 条错误未显示")
        print("-" * 62)
        if rep.errors:
            print(f"结论：不通过 ｜ ERROR {len(rep.errors)} ｜ WARN {len(rep.warns)}")
            print("先修 ERROR 再进入人工评分。")
        else:
            print(f"结论：通过 ｜ ERROR 0 ｜ WARN {len(rep.warns)}")
            if rep.warns:
                print("WARN 需在自评审报告中逐条说明。")
    return 0 if not rep.errors else 1


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    sys.exit(main())
