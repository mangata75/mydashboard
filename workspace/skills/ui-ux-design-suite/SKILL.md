---
name: ui-ux-design-suite
description: 一体化 UI 设计 + 审计 skill。综合设计知识层(原 ui-ux-pro-max 的数据与脚本，现位于 distinctive-ai-design/knowledge) + ui-ux-design(2026 趋势/Tailwind+Shadcn/WCAG 2.2/微交互) + ui-audit(审计评估)。设计 → 审计 → 迭代 完整闭环。用于设计新 UI、改进现有 UI、产出设计系统 tokens、审计评估现有界面(视觉层级/无障碍/认知负荷/导航)。
---

# UI Design Suite（设计 + 审计 一体化）

> 融合三个来源：设计知识层（原 `ui-ux-pro-max`，现位于 `distinctive-ai-design/knowledge/`）、`ui-ux-design`（现代设计细节）、`ui-audit`（审计框架）。
> 使用方式：设计 → 审计 → 迭代，闭环交付。需要时两者一起用。

---

## 何时使用

- 设计新 UI / 改进现有 UI（React/Vue/Svelte/Tailwind/HTML-CSS）
- 产出设计系统 tokens（色彩/排版/间距/圆角/阴影）
- **审计评估现有界面**（视觉层级/无障碍/认知负荷/导航）
- 评审/批判已有设计，给出具体改进

---

## 工作流（设计 → 审计 → 迭代）

### 阶段 1：设计（Design）

**1. 分诊**（只问必要的，避免做错方向）
- 目标平台 / 技术栈 / 目标与约束（转化率、品牌调性、WCAG AA?）/ 现有材料（截图/Figma/仓库/URL）

**2. 设计系统 tokens**（用 `distinctive-ai-design` 的知识层）
- 色彩、排版（2-3 组字体搭配）、间距（8px 倍数）、圆角、阴影
- 参考 `skills/distinctive-ai-design/knowledge/assets/data/`（colors/styles/charts/web-interface/landing 等；完整数据在 `knowledge/data/`）

**3. 布局与组件规范**
- 明确组件名、状态（empty/loading/error）、交互
- 覆盖键盘导航、focus 状态、对比度

**4. 现代设计细节**（用 `ui-ux-design`）
- **移动优先**：320px 起，断点 576/768/992/1200，单列默认
- **2026 设计趋势** + Tailwind 模式 + **Shadcn/ui 集成**（配 React/radix 栈）
- **微交互**与动效
- 参考 `skills/@clawhub_itsjustdri/ui-ux-design/UI_UX_MASTER_GUIDE.md`

**5. 无障碍**（WCAG 2.2）
- 文本对比度 ≥4.5:1、键盘可操作、focus 可见、语义化结构

### 阶段 2：审计（Audit）—— 用 `ui-audit` 框架

对设计产物/现有 UI 逐项审计：

| 维度 | 检查点 |
|------|--------|
| **视觉层级** | 大小/颜色/留白/邻近性是否引导注意力 |
| **无障碍** | WCAG 2.2、对比度、键盘、读屏语义 |
| **认知负荷** | 是否过度、信息是否分块、默认值是否合理 |
| **导航** | 路径是否清晰、返回/错误态是否完备 |

参考 `skills/@clawhub_tommygeoco/ui-audit/references/`（00-core-framework / 01-anchors / 02-information-scaffold / 10-checklist-new-interfaces 等）

### 阶段 3：迭代（Iterate）

- 审计发现问题 → 回到阶段 1 修正 → 再审计，直到通过

---

## 协同用法（三种模式）

| 模式 | 流程 | 适用 |
|------|------|------|
| **设计为主** | 阶段1 → 阶段2 快速审计 | 新 UI / 改版 |
| **审计为主** | 直接阶段2 | 评估现有 UI（如回退后的 dashboard） |
| **完整闭环** | 1 → 2 → 3 迭代 | 高标准交付 |

---

## 引用清单（单一事实源，源 skill 更新自动生效）

- `skills/distinctive-ai-design/`（SKILL.md + knowledge/ 含 data、assets/data、`scripts/design_system.py`）
  - 路径变更说明：原 `ui-ux-pro-max` 已于 2026-10-28 归档至 `~/archive/skills/ui-ux-pro-max-20261028/`，数据与脚本迁入上述路径
- `skills/@clawhub_itsjustdri/ui-ux-design/`（SKILL.md + UI_UX_MASTER_GUIDE.md）
- `skills/@clawhub_tommygeoco/ui-audit/`（SKILL.md + references/）

---

## 输出标准

- ASCII tokens/变量（除非项目用 Unicode）
- 必须覆盖：间距/字阶/字体搭配/色彩 tokens/组件状态
- 必须覆盖：empty/loading/error、键盘导航、focus 状态、对比度

*融合版 v1.0 — 2026-08-17，由 ui-ux-pro-max + ui-ux-design + ui-audit 融合*
