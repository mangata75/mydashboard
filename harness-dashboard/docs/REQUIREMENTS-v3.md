# Harness Dashboard v3.0 - 需求文档

## 1. 技术栈要求

| 技术 | 版本 | 说明 |
|------|------|------|
| React | 18.3.1 | 前端框架 |
| TypeScript | 5.4.5 | 类型安全 |
| Vite | 5.2.11 | 构建工具 |
| Tailwind CSS | 3.4.3 | 所有样式用 Tailwind 类名 |
| Framer Motion | 12.x | 入场和悬停动画 |
| Radix UI | 最新 | 对话框/弹出层 |
| Lucide React | 0.378 | 图标库 |

---

## 2. 功能需求

### 2.1 星辰粒子背景

**实现方式**: Canvas 2D（不用 Three.js）

**参数**:
- 粒子数量: 80-120 颗
- 背景: 深空蓝黑渐变
- 动画: 缓慢漂浮 + 独立闪烁（透明度变化）
- 交互: 鼠标移动时粒子产生轻微排斥/跟随效果
- 性能: requestAnimationFrame，确保 60fps

### 2.2 主页面内容

**中央卡片**:
- 毛玻璃效果（backdrop-blur）
- 标题、副标题、CTA 按钮
- Framer Motion 入场动画（fadeInUp）

**功能特性卡片**:
- 三个卡片，带图标
- 悬停时弹性放大/发光效果

### 2.3 交互细节

- 页面加载时星星由暗渐亮
- 鼠标悬停按钮时，周围粒子略微加速
- Tailwind transition + Framer Motion whileHover

### 2.4 项目目录修复

**问题**: v2.0 只能看到 harness-dashboard 的目录结构

**需求**: 能查看不同项目的目录结构

**方案**:
- 项目详情页根据 URL 参数动态加载项目目录
- 支持多个项目的目录展示

---

## 3. 类型安全

**粒子接口**:
```typescript
interface Particle {
  x: number
  y: number
  radius: number
  opacity: number
  velocity: { x: number; y: number }
  twinkleSpeed: number
  twinklePhase: number
}
```

---

## 4. 任务分解

### Wave 0: 粒子背景
- T-001: 创建 ParticleCanvas 组件
- T-002: 实现粒子生成和动画逻辑
- T-003: 添加鼠标交互效果

### Wave 1: 主页面重构
- T-004: 创建 GlassCard 毛玻璃卡片组件
- T-005: 重构首页布局
- T-006: 添加 Framer Motion 入场动画

### Wave 2: 功能卡片
- T-007: 创建 FeatureCard 组件
- T-008: 实现三个功能特性展示
- T-009: 添加悬停动效

### Wave 3: 目录修复
- T-010: 修复项目目录动态加载
- T-011: 支持多项目目录展示

### Wave 4: 样式优化
- T-012: 整体样式调整
- T-013: 响应式优化
- T-014: 性能测试

---

**预估工时**: 0.5 天

**创建时间**: 2026-05-12