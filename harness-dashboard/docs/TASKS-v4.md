# Harness Dashboard v4.0 - 任务分解

> 版本: 4.0.0  
> 创建时间: 2026-05-12  
> 状态: DRAFT

---

## Wave 0: 基础架构

| Task ID | 任务 | 依赖 | 预估 | 状态 |
|---------|------|------|------|------|
| T-001 | 创建 cosmic.ts 类型定义 | 无 | 5min | pending |
| T-002 | 创建 useAnimationFrame Hook | 无 | 10min | pending |
| T-003 | 创建 useParallax Hook | 无 | 10min | pending |
| T-004 | 创建 cosmic-renderer.ts 工具 | 无 | 15min | pending |

---

## Wave 1: 宇宙背景层

| Task ID | 任务 | 依赖 | 预估 | 状态 |
|---------|------|------|------|------|
| T-005 | CosmicBackground 组件（星云） | T-001, T-002 | 20min | pending |
| T-006 | StarField 组件（150颗星辰） | T-001, T-002 | 25min | pending |
| T-007 | ConstellationLines 组件 | T-001, T-006 | 15min | pending |

---

## Wave 2: 行星与轨道层

| Task ID | 任务 | 依赖 | 预估 | 状态 |
|---------|------|------|------|------|
| T-008 | PlanetSystem 组件（2-3行星） | T-001, T-002 | 20min | pending |
| T-009 | OrbitRing 组件（轨道+流光） | T-001, T-002 | 25min | pending |
| T-010 | CosmicDust 组件（尘埃） | T-001, T-002 | 15min | pending |
| T-011 | Comet 组件（彗星） | T-001, T-002 | 15min | pending |

---

## Wave 3: UI 组件

| Task ID | 任务 | 依赖 | 预估 | 状态 |
|---------|------|------|------|------|
| T-012 | FlowStage 组件（流程卡片） | T-001 | 20min | pending |
| T-013 | ProjectTree 组件（目录树） | 无 | 15min | pending |
| T-014 | ChatPanel 组件（对话面板） | 无 | 20min | pending |
| T-015 | CosmicButton 组件（涟漪效果） | 无 | 15min | pending |

---

## Wave 4: 页面整合

| Task ID | 任务 | 依赖 | 预估 | 状态 |
|---------|------|------|------|------|
| T-016 | Header 组件重构 | T-012 | 10min | pending |
| T-017 | MainLayout 组件 | T-005~T-015 | 15min | pending |
| T-018 | HomePage 重构（整合所有层） | T-017 | 20min | pending |

---

## Wave 5: 交互与优化

| Task ID | 任务 | 依赖 | 预估 | 状态 |
|---------|------|------|------|------|
| T-019 | 悬停轨道加速交互 | T-009, T-012 | 15min | pending |
| T-020 | 视差效果集成 | T-003, T-006 | 10min | pending |
| T-021 | 性能测试与调优 | T-018 | 15min | pending |

---

## 总计

- **任务数**: 21
- **预估时间**: ~4 小时
- **Wave 数**: 6

---

**状态**: DRAFT  
**下一步**: 用户确认后开始 Wave 0