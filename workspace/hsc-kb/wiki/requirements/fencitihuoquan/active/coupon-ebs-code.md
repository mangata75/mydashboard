---
title: EBS代码
type: requirement
project: fencitihuoquan
priority: high
status: draft
sources:
- raw/requirements/fencitihuoquan/coupon-ebs-code.md
related:
- "[[coupon-list]]"
created: 2026-07-14
updated: 2026-07-15
---

## 交互说明

- 账号拥有按钮权限 & 合同状态为"待打印"或"已打印"或"已发布"或"已终止"或"已过期" 才允许点击
- 点击【EBS代码】按钮，弹出EBS代码弹窗

## 弹窗字段

| 字段 | 类型 | 必填 | 规则 |
|------|------|------|------|
| EBS代码类型 | 单选下拉框 | 是 | 枚举值：2、6；默认提示"请选择" |
| EBS代码 | 文本框 | 是 | 仅支持数字、字母；长度20位 |

## 按钮

- 确定：校验并提交
- 取消：关闭弹窗

## 校验逻辑

1. 必填项校验：未填写时提示
2. 格式校验：仅支持20位以下的数字和字母

## 提交后

- 校验通过后更新EBS代码
- 记录操作日志，操作类型"编辑EBS代码"

## 相关文档

- [[coupon-list]] — 列表页面，按钮入口