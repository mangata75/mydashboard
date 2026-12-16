---
title: 分次提货券合同业务流程图
type: requirement
project: fencitihuoquan
priority: high
status: draft
sources:
- raw/diagrams/fencitihuoquan-business-flow.md
- raw/diagrams/fencitihuoquan-lifecycle.md
- raw/diagrams/fencitihuoquan-state-description.md
- raw/diagrams/fencitihuoquan-state-transition.md
- raw/diagrams/fencitihuoquan-state-buttons.md
related:
- "[[ticket-system-business-flow]]"
- "[[states/概览]]"
- "[[states/草稿]]"
- "[[states/待审核]]"
- "[[states/待发布]]"
- "[[states/制卡中]]"
- "[[states/制卡失败]]"
- "[[states/待打印]]"
- "[[states/已打印]]"
- "[[states/已发布]]"
- "[[states/已过期]]"
- "[[states/已终止]]"
created: 2026-07-10
updated: 2026-07-13
---

> 本文档已按状态拆分为独立文档，请查看 [[states/概览]] 获取完整状态导航。

---

## 状态索引

| 状态 | 说明 |
|------|------|
| [[states/草稿]] | 合同创建后的初始状态 |
| [[states/待审核]] | 合同已提交审核 |
| [[states/待发布]] | 审核通过，等待发布 |
| [[states/制卡中]] | 发布后制卡中 |
| [[states/待打印]] | 制卡成功，等待打印 |
| [[states/已打印]] | 已打印券码 |
| [[states/已发布]] | 核心运营状态 |
| [[states/已过期]] | 合同已过期 |
| [[states/已终止]] | 合同已终止 |
| [[states/制卡失败]] | 制卡失败异常态 |

## 完整业务流程图

```mermaid
flowchart TD
    subgraph 新增合同
        A1[填写企业基本信息] --> A2[设置活动合同基本信息]
        A2 --> A3[设置提货券规则]
        A3 --> A4[草稿]
    end
    
    subgraph 送审
        A4 --> B[送审]
        B --> C[待审核]
    end
    
    subgraph 审核
        C --> D1[审核通过]
        C --> D2[审核不通过]
        D1 --> E[待发布]
        D2 --> A4
    end
    
    subgraph 发布
        E --> F[发布]
        F --> G[制卡中]
    end
    
    subgraph 制卡
        G --> H1[制卡成功]
        G --> H2[制卡失败]
        H1 --> I[待打印]
        H2 --> E
    end
    
    subgraph 打印
        I --> J[打印]
        J --> K[已打印]
    end
    
    subgraph 灌点
        I --> L1[灌点]
        K --> L2[灌点]
        L1 --> M[已发布]
        L2 --> M
    end
    
    subgraph 已发布运营
        M --> N1[变更合同信息]
        M --> N2[申请特殊发票]
        M --> N3[修改开票信息]
        M --> N4[修改专票]
        M --> N5[EBS代码]
        M --> N6[获取口令]
        M --> N7[延期使用]
        M --> N8[终止]
    end
    
    subgraph 已过期
        M --> O[合同过期]
        O --> P[已过期]
        P --> Q1[延期使用]
        P --> Q2[终止]
        P --> Q3[余额转移]
        Q1 --> M
    end
    
    subgraph 已终止
        N8 --> R[已终止]
        Q2 --> R
        R --> S[余额转移]
    end
```

## 状态流转简表

| 操作 | 前置状态 | 后置状态 |
|------|----------|----------|
| 提交 | 草稿 | 待审核 |
| 审核通过 | 待审核 | 待发布 |
| 审核不通过 | 待审核 | 草稿 |
| 发布 | 待发布 | 制卡中 |
| 制卡成功 | 制卡中 | 待打印 |
| 制卡失败 | 制卡中 | 待发布 |
| 打印 | 待打印 | 已打印 |
| 灌点（待打印） | 待打印 | 已发布 |
| 灌点（已打印） | 已打印 | 已发布 |
| 合同过期 | 已发布 | 已过期 |
| 延期使用（已过期） | 已过期 | 已发布 |
| 终止（已发布） | 已发布 | 已终止 |
| 终止（已过期） | 已过期 | 已终止 |
| 余额转移 | 已终止 | 已终止（状态不变） |

## 列表页操作按钮

- 详情、编辑、日志、导出合同列表、灌点名单、数据、查看密码、一键领取、修改是否允许延期、券码作废
