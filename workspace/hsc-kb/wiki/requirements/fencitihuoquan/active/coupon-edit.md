---
title: 编辑合同
type: requirement
project: fencitihuoquan
priority: high
status: draft
sources:
- raw/requirements/fencitihuoquan/coupon-edit.md
related:
- "[[coupon-create-step1]]"
- "[[coupon-create-step2]]"
- "[[coupon-create-step3]]"
- "[[coupon-list]]"
- "[[states/草稿]]"
- "[[states/待发布]]"
created: 2026-07-14
updated: 2026-07-14
---

## 交互说明

- 账号拥有按钮权限 & 合同状态为"草稿"或"待发布"或"审核不通过"时允许点击
- 点击【编辑】按钮，跳转至提货券合同页面（展示第一步，可点击下一步查看第二、三步）

## 字段规则

- 所有字段都可以修改
- 校验逻辑同新增页面

## 提交后

- 校验通过，toast提示：操作成功！
- 合同状态变为"草稿"
- 记录操作日志，操作类型记为"编辑合同"

## 补充说明

- **编辑后流程**：待发布状态下编辑后变草稿，需重新走送审-审核流程。审核不通过状态编辑后也是如此（变草稿→重新送审）

## 相关文档

- [[coupon-create-step1]] — 编辑时跳转到步骤1页面
- [[coupon-create-step2]] — 编辑时跳转到步骤2页面
- [[coupon-create-step3]] — 编辑时跳转到步骤3页面
- [[coupon-list]] — 列表页面，编辑按钮的入口
- [[states/草稿]] — 编辑后状态变更为草稿
- [[states/待发布]] — 待发布状态也允许编辑