---
title: 详情
type: requirement
project: fencitihuoquan
priority: high
status: draft
sources:
- raw/requirements/fencitihuoquan/coupon-detail.md
related:
- "[[coupon-create-step1]]"
- "[[coupon-create-step2]]"
- "[[coupon-create-step3]]"
- "[[coupon-list]]"
created: 2026-07-14
updated: 2026-07-14
---

## 交互说明

- 账号拥有按钮权限时允许点击
- 点击【详情】按钮，跳转至提货券合同页面（展示第一步，可点击下一步查看第二、三步）

## 字段规则

- 所有字段置灰不可编辑
- 展示字段同新增合同页面（含V1.4新增：中台客户编码、赊销合同编号；V2.0新增：赊销合同类型）

## 展示条件

- 赊销合同类型：仅付款方式为"赊销"时展示，位于付款方式底下

## 补充说明

- **详情页底部按钮**：不显示"下一步"，仅显示返回/取消按钮

## 相关文档

- [[coupon-create-step1]] — 详情跳转到步骤1页面（只读）
- [[coupon-create-step2]] — 详情跳转到步骤2页面（只读）
- [[coupon-create-step3]] — 详情跳转到步骤3页面（只读）
- [[coupon-list]] — 列表页面，详情按钮的入口