## 2026-07-10 18:42
- **操作**: discussion
- **议题**: 文档粒度问题
- **问题**: 业务流程图文档约7.9KB，每次查询功能点时都会加载整个文档，太重
- **待讨论方案**: 拆分为1个概览文档（保留全貌）+ N个独立功能点文档（精准查询）
- **状态**: 待讨论

## 2026-07-15 17:48
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-quota-calc.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-quota-calc.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 额度试算功能。新增合同/送审/发布三个入口触发，弹窗展示赊销额度试算信息，含合同基本信息、可用额度计算、额度明细列表

## 2026-07-15 17:47
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-export-code-detail.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-export-code-detail.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 导出券号段明细功能。合同列表页点击导出券号段明细按钮，弹窗查看券码明细，支持按券面额/券码/状态筛选，导出Excel至下载中心

## 2026-07-15 17:44
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-log.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-log.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 操作日志功能。合同列表页日志按钮，弹窗展示操作日志，支持按操作时间/操作类型筛选，22种操作类型枚举，分页展示

## 2026-07-15 17:36
- **操作**: fix
- **议题**: 状态文档补充遗漏按钮
- **修复**:
  - states/制卡中: 制卡失败后置状态修正为制卡失败状态（非直接到待发布）
  - states/待发布: 补充修改开票信息、修改专票
  - states/已发布: 补充灌点名单、修改是否允许延期、异码作废
  - states/待打印: 补充变更合同信息、修改开票信息、修改专票、EBS代码、异码作废
  - states/已打印: 补充打印（可再次打印）、变更合同信息、修改开票信息、修改专票、EBS代码、异码作废
  - states/已过期: 补充灌点名单、修改开票信息、修改专票、EBS代码、异码作废、修改是否允许延期

## 2026-07-15 17:35
- **操作**: qa
- **议题**: 第三轮业务逻辑追问
- **补充内容**:
  - coupon-create-step1: 中台客户编号带出企业信息、匹配不到不允许填、通过"修改开票信息"修改
  - coupon-edit: 待发布/审核不通过编辑后变草稿，需重新送审
  - coupon-detail: 详情页底部不显示"下一步"，仅返回
  - coupon-get-password: 口令模板固定，仅合同编号不同
  - coupon-terminate: 已终止可操作余额转移、制卡失败终止赊销合同不影响
  - coupon-guandian-list: 一键领取分批处理
  - coupon-list: 互斥逻辑前端控制

## 2026-07-15 17:22
- **操作**: qa
- **议题**: 第二轮业务逻辑追问，补充和修正
- **补充内容**:
  - coupon-code-void: 不可逆无恢复、全部作废后无法余额转移
  - coupon-submit-review: 额度试算弹窗在预期弹框上方
  - coupon-review: 超180天自动驳回（明确）、确认"当前节点审核人员"条件正确
  - coupon-delay-use: 可无限延期、灌点/打印不会共存
  - coupon-create-step2: 修正"预付"→"全额付款"
  - coupon-modify-contract: 修正可用渠道联动表按合同状态分开展示
  - raw/coupon-review: 超时处理"自动处理"→"自动驳回"

## 2026-07-15 17:05
- **操作**: qa
- **议题**: 业务逻辑追问，补充遗漏场景
- **补充内容**:
  - coupon-balance-transfer: 原合同状态不变、金额全部作废、可无限转移、特殊发票状态不继承
  - coupon-publish: 制卡全部成功→疑似已发布/待打印（待确认）
  - coupon-guandian: 覆盖导入时已领券仍有效、用户注销未处理
  - coupon-modify-contract: 活动可新增门店、固定排除有独立配置页
  - coupon-print: 创建人离职有"变更创建人"功能
  - coupon-special-invoice: 发券门店只有1个

## 2026-07-15 16:54
- **操作**: fix
- **议题**: 全面扫描 raw→wiki 对比，修复遗漏和错误
- **修复文档**:
  - **coupon-ebs-code**: 补充按钮说明、默认提示"请选择"、更新EBS代码
  - **coupon-guandian**: 补充文件列表表格、各校验规则详细错误提示
  - **coupon-modify-invoice**: 补充按钮说明、字段规则补充"不限制特殊字符"等
  - **coupon-modify-special-invoice**: 补充按钮说明、补充"与修改开票信息的区别"对比表、发票类型默认提示
  - **coupon-modify-contract**: 补充选择门店弹窗、大超固定排除表、合同编号/名称字段
  - **coupon-print**: 补充号段说明、变更限制提示文案、导出结果状态、校验错误提示
  - **coupon-list**: 补充"问题反馈：B2b业拓"
  - **coupon-create-step2**: 修正发券门店字段类型（按钮触发弹窗）、补充逾期校验逻辑
  - **coupon-create-step3**: 修正券抬头/券活动名称必填状态（是）、修正商品范围字段类型（按钮触发弹窗）

## 2026-07-14 19:13
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-code-void.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-code-void.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 券码作废功能。已终止/待打印/已打印/已发布/已过期&存在未作废余额可操作，3种作废方式（全部券码/指定单个/指定号段8位数字），操作不可逆，调用提货券服务作废。graph.json新增节点+1条边（关联列表页）

## 2026-07-14 19:03
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-balance-transfer.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-balance-transfer.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 余额转移功能。已过期/已终止&全额付款&收款=合同金额可操作，新合同生成（活动时间≤当前+6个月、合同金额自动计算、面额/张数可修改），原合同券码作废余额归0，新合同特殊发票/变更合同信息不可操作。graph.json新增节点+4条边（关联已过期/已终止/草稿状态、列表页）

## 2026-07-14 18:51
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-delay-use.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-delay-use.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 延期使用功能。已过期&允许延期&非余额转移合同可操作，付款方式校验（赊销已发放/未发放/全额付款），修改活动结束日期，灌点→已发布，打印→已打印。graph.json新增节点+4条边（关联已过期/已发布/已打印状态、列表页）

## 2026-07-14 18:25
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-modify-contract.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-modify-contract.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 变更合同信息功能。修改活动时间（区分框架/非框架合同校验）、发券方式、可用渠道（联动营业形态）、活动门店、商品范围。graph.json新增节点+2条边（关联步骤2、列表页）

## 2026-07-14 18:19
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-ebs-code.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-ebs-code.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: EBS代码功能。EBS代码类型（枚举值2、6）和EBS代码（20位数字字母）编辑。graph.json新增节点+1条边（关联列表页）

## 2026-07-14 17:13
- **操作**: update
- **更新页面**: wiki/requirements/fencitihuoquan/index.md
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 补充所有功能点索引描述，加入关键词便于grep搜索（PDF加密、列印卡、框架合同、纸质专票、APP兑券、赊销合同编号、优鲜APP等），统计更新为18个需求

## 2026-07-14 17:04
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-modify-special-invoice.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-modify-special-invoice.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 修改专票功能。发票类型固定为纸质增值税专票，字段置灰带出，直接更新不生成待审核记录。graph.json新增节点+2条边（关联修改开票信息、列表页）

## 2026-07-14 16:57
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-modify-invoice.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-modify-invoice.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 修改开票信息功能。含发票类型、发票发放、开票抬头、税号、注册地址、银行信息等字段，附件上传，校验后生成待审核记录。graph.json新增节点+2条边（关联步骤1、列表页）

## 2026-07-14 16:52
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-get-password.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-get-password.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 获取提货券口令功能。已发布状态可获取，弹窗展示合同编号/名称/活动时间/口令文本，复制口令引导用户登录优鲜APP领券。graph.json新增节点+2条边（关联已发布状态、列表页）

## 2026-07-14 16:47
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-guandian-list.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-guandian-list.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 灌点名单功能。查看已导入的灌点记录列表，含一键领取操作（批量绑定未领取手机号）。graph.json新增节点+3条边（关联灌点功能、已发布状态、列表页）

## 2026-07-14 16:39
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-guandian.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-guandian.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
  - wiki/requirements/fencitihuoquan/active/states/已发布.md（反向更新：灌点按钮）
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 灌点功能。已发布状态可灌点，上传Excel批量导入（含手机号、面额、数量），7步校验逻辑（格式校验、重复校验、注册校验、数量累计校验等）。graph.json新增节点+2条边（关联已发布状态、列表页）

## 2026-07-14 16:25
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-terminate.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-terminate.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
  - states/待打印.md（反向更新：终止按钮）
  - states/已打印.md（反向更新：终止按钮）
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 终止合同功能。待打印/已打印/已发布状态可终止，含赊销合同联动规则（框架合同/非框架合同差异）。graph.json新增节点+5条边（关联3个前置状态、已终止状态、列表页）

## 2026-07-14 16:10
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-print.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-print.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 打印券码功能。含打印方式选择（打印PDF文件/下载列印卡文件）、券码范围联动（全部/指定号段/指定单个）、打印方式变更限制（首次选定不可改）、导出结果、PDF加密密码钉钉通知。graph.json新增节点+3条边（关联待打印/已打印状态、列表页）

## 2026-07-14 15:55
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-publish.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-publish.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
  - wiki/requirements/fencitihuoquan/active/states/待发布.md（反向更新：发布按钮）
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 发布功能。待发布状态允许发布，含3种弹窗场景（基础确认、逾期提示、额度超限）、赊销框架合同校验、余额转移合同校验、制卡结果联动。graph.json新增节点+5条边（关联待发布/制卡中/待打印/已发布状态、列表页）

## 2026-07-14 15:49
- **操作**: update
- **更新页面**: 所有状态文档（states/草稿、待审核、待发布、已发布、制卡中、制卡失败、待打印、已打印、已过期、已终止）
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 反向更新状态文档的允许操作表格。新增功能（详情）反向补充到各状态文档的允许操作中

## 2026-07-14 15:40
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-special-invoice.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-special-invoice.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 申请特殊发票功能。含发票信息表格（开票商品名称、规格、单位、数量、单价、金额、金额合计）、附件上传、8步校验逻辑（已申请拦截、白名单校验、余额转移校验等）。graph.json新增节点+2条边（关联已发布状态、列表页）

## 2026-07-14 15:31
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-export.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-export.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 导出合同列表功能。弹窗选择全部/当前选择，跳转下载中心，含31个导出字段。graph.json新增节点+2条边（关联列表页）

## 2026-07-14 15:28
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-detail.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-detail.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 详情功能。点击跳转提货券合同页面，所有字段置灰只读。graph.json新增节点+4条边（关联新增合同3步、列表页）

## 2026-07-14 14:25
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-review.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-review.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 审核功能。待审核状态允许点击，弹出审核弹窗展示合同详情（置灰），审核通过→待发布，审核驳回→草稿。含逾期校验、营业形态区分展示字段。graph.json新增节点+4条边（关联待审核/待发布/草稿状态、列表页）

## 2026-07-14 14:10
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-submit-review.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-submit-review.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 送审功能。草稿状态允许送审，弹窗确认后进入待审核状态，含赊销校验逻辑、发放状态校验、工作门户待办、钉钉消息提醒。graph.json新增节点+3条边（关联草稿/待审核状态、列表页）

## 2026-07-14 14:08
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-edit.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-edit.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 编辑合同功能。草稿/待发布/审核不通过状态允许编辑，跳转新增合同页面修改，提交后变草稿。graph.json新增节点+7条边（关联新增合同3步、草稿/待发布状态、列表页）

## 2026-07-14 11:18
- **操作**: update
- **更新页面**:
  - wiki/requirements/fencitihuoquan/active/coupon-create-step1.md
  - wiki/requirements/fencitihuoquan/active/coupon-create-step2.md
  - raw/requirements/fencitihuoquan/coupon-create-step1.md
  - raw/requirements/fencitihuoquan/coupon-create-step2.md
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 根据Kimi K2.6截图识别结果修正字段。步骤1：移除中台客户编码字段（Kimi未识别），补充发票发放字段；步骤2：新增活动门店字段，门店代位→门店业代，营业会员卡→商业会员卡，删除地推人员（V1.3已移除）；步骤3：修正字段为提货券配置（商品范围、券图标、券抬头、券活动名称、券面额、券张数、券名称、券文案、使用说明、卖场说明、发券总额），移除之前Doubao误识别的合同基础信息字段

## 2026-07-14 10:34
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-create-step3.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-create-step3.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 新增合同步骤3 - 设置提货券规则。含合同基础信息（合同所属公司、品牌、合同时间、返利基数/比例、服务费率、指定门店）、商品范围模块（排除品类弹窗）、券面图上传、提货券多组配置、确认提交全链路校验。graph.json新增节点+4条边（关联步骤2、草稿状态、业务流程图）

## 2026-07-14 10:11
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-create-step2.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-create-step2.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 新增合同步骤2 - 设置活动合同基本信息。含合同名称、活动时间、联系人、发券门店（弹窗选择）、营业形态（联动）、门店代位、发券方式、可用渠道、返利形式、合同金额等字段。graph.json新增节点+4条边（关联步骤1、草稿状态、业务流程图）

## 2026-07-14 10:03
- **操作**: ingest
- **源文档**: raw/requirements/fencitihuoquan/coupon-create-step1.md
- **创建页面**: wiki/requirements/fencitihuoquan/active/coupon-create-step1.md
- **更新页面**:
  - wiki/requirements/fencitihuoquan/index.md
  - graph.json
- **知识类型**: requirement
- **项目**: fencitihuoquan
- **说明**: 新增合同步骤1 - 填写企业基本信息。含企业基础信息、发票发放与发票信息、开票与税务信息、付款方式与合同附件四大模块。graph.json新增节点+5条边（关联coupon-list、草稿状态、已发布状态、已终止状态、业务流程图）

## 2026-07-14 09:39
- **操作**: update
- **议题**: 补充操作按钮与状态节点的关联
- **变更**:
  - graph.json: 新增 `diagram-fencitihuoquan-business-flow` 节点（导航页），建立导航页→全部10个状态节点的同属功能边
  - graph.json: coupon-list 节点新增10条后置操作边，关联操作按钮到对应状态节点（送审→草稿、审核→待审核、发布→待发布、打印→待打印、灌点→已发布、终止→已终止等）
  - fencitihuoquan-business-flow.md: Frontmatter related 补充全部10个状态文档的 wikilinks
  - coupon-list.md: Frontmatter related 补充全部10个状态文档的 wikilinks
- **效果**: 操作按钮与状态节点之间建立了完整的关联关系，查询"某个操作对应什么状态"时可通过 graph.json 图遍历直接定位

## 2026-07-13 18:24
- **操作**: refactor
- **议题**: 文档粒度问题 - 已执行
- **方案**: 按状态拆分为1个概览 + 10个状态文档
- **变更**:
  - 创建 `states/` 目录，包含 概览.md + 10个状态文档
  - 每个状态文档包含：状态说明、前置状态、后置状态、允许操作、展示按钮、关联流程图
  - 旧 `fencitihuoquan-business-flow.md` 精简为导航页（保留全景图+索引）
  - 更新 `index.md` 索引
  - 更新 `graph.json`（13节点 + 18条边）
- **效果**: 查询单个状态时仅加载 ~0.6-1.4KB，而非原来的8KB