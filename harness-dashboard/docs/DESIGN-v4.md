# Harness Dashboard v4.0 - 设计文档

> 版本: 4.0.0  
> 创建时间: 2026-05-12  
> 状态: DRAFT

---

## 1. 架构设计

### 1.1 组件分层

```
src/
├── components/
│   ├── canvas/
│   │   ├── CosmicBackground.tsx    # 宇宙背景 Canvas
│   │   ├── StarField.tsx           # 星辰粒子系统
│   │   ├── PlanetSystem.tsx        # 行星 + 轨道
│   │   ├── CosmicDust.tsx          # 尘埃粒子
│   │   ├── OrbitRing.tsx           # 轨道环 + 流光
│   │   ├── Comet.tsx               # 彗星效果
│   │   └── ConstellationLines.tsx  # 星座连线
│   ├── ui/
│   │   ├── GlassCard.tsx           # 毛玻璃卡片（复用v3）
│   │   ├── FlowStage.tsx           # 流程阶段卡片
│   │   ├── ProjectTree.tsx         # 项目目录树
│   │   ├── ChatPanel.tsx           # AI 对话面板
│   │   └── CosmicButton.tsx        # 宇宙风格按钮
│   └── layout/
│       ├── Header.tsx              # 顶部标题
│       └── MainLayout.tsx          # 主布局
├── pages/
│   └── HomePage.tsx                # 首页（重构）
├── hooks/
│   ├── useCosmicCanvas.ts          # Canvas 管理 Hook
│   ├── useParallax.ts              # 视差效果 Hook
│   └── useAnimationFrame.ts        # 动画帧 Hook
├── utils/
│   ├── cosmic-renderer.ts          # 宇宙渲染核心逻辑
│   ├── particle-system.ts          # 粒子系统工具
│   └── constellation.ts            # 星座连线算法
└── types/
    └── cosmic.ts                   # 宇宙元素类型定义
```

### 1.2 Canvas 分层策略

| Canvas | 内容 | 刷新频率 |
|--------|------|---------|
| Layer 0 | 星云背景 | 60fps（缓慢旋转） |
| Layer 1 | 星辰 + 星座连线 | 60fps / 30fps（连线降频） |
| Layer 2 | 行星 + 轨道 + 尘埃 | 60fps |
| Layer 3 | 彗星（偶发） | 按需触发 |

---

## 2. 类型定义

### 2.1 粒子类型

```typescript
interface Star {
  id: number
  x: number
  y: number
  radius: number
  baseOpacity: number
  opacity: number
  twinkleSpeed: number
  twinklePhase: number
  color: string // '#ffffff' | '#blue' | '#purple'
}

interface Planet {
  id: number
  x: number
  y: number
  radius: number
  color: string
  glowRadius: number
  orbitRadius: number
  orbitSpeed: number
  rotationAngle: number
}

interface DustParticle {
  id: number
  x: number
  y: number
  velocity: { x: number; y: number }
  size: number
  opacity: number
  trailLength: number
  lifetime: number
}

interface OrbitRing {
  centerX: number
  centerY: number
  radiusX: number
  radiusY: number
  rotation: number
  particles: OrbitParticle[]
}

interface Comet {
  x: number
  y: number
  velocity: { x: number; y: number }
  tailLength: number
  opacity: number
  active: boolean
}
```

### 2.2 星座连线算法

```typescript
interface ConstellationLine {
  starA: number // Star.id
  starB: number // Star.id
  opacity: number
  maxDistance: number // 80px
}
```

---

## 3. 性能优化策略

### 3.1 requestAnimationFrame 管理

```typescript
// 单一动画循环，统一调度
function mainAnimationLoop(timestamp: number) {
  // 1. 星云背景（每帧更新）
  updateNebula(timestamp)
  
  // 2. 星辰闪烁（每帧）
  updateStars(timestamp)
  
  // 3. 星座连线（每30帧）
  if (frameCount % 30 === 0) {
    updateConstellations()
  }
  
  // 4. 行星 + 轨道（每帧）
  updatePlanets(timestamp)
  
  // 5. 尘埃（每帧）
  updateDust(timestamp)
  
  // 6. 彗星（偶发）
  if (comet.active) updateComet(timestamp)
  
  // 绘制所有层
  renderAllLayers()
  
  frameCount++
  requestAnimationFrame(mainAnimationLoop)
}
```

### 3.2 粒子数量控制

| 类型 | 数量 | 说明 |
|------|------|------|
| 星辰 | 150 | 固定 |
| 尘埃 | 30-50 | 动态生成/回收 |
| 轨道流光 | 10-15 | 每轨道 |
| 彗星 | 0-1 | 偶发 |
| **总计** | **≤200** | 符合性能目标 |

---

## 4. 交互实现

### 4.1 视差效果

```typescript
// useParallax Hook
function useParallax(stars: Star[], mousePosition: { x: number; y: number }) {
  return stars.map(star => ({
    ...star,
    // 鼠标位置影响偏移（距离越远影响越大）
    parallaxX: (mousePosition.x - centerX) * 0.02 * (star.distanceFactor),
    parallaxY: (mousePosition.y - centerY) * 0.02 * (star.distanceFactor),
  }))
}
```

### 4.2 悬停轨道加速

```typescript
// FlowStage 组件悬停时
onHover={() => {
  // 轨道流光粒子加速 2x
  // 向卡片靠拢（调整轨道半径）
}}
```

### 4.3 涟漪效果

```typescript
// CosmicButton 点击
onClick={(e) => {
  const rect = buttonRef.current.getBoundingClientRect()
  const ripple = {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
    radius: 0,
    maxRadius: 100,
    opacity: 1,
  }
  // 动画扩散
}}
```

---

## 5. 样式设计

### 5.1 毛玻璃卡片

```css
/* Tailwind 类名 */
glass-card {
  /* backdrop-blur-xl backdrop-saturate-150 */
  /* bg-white/10 border-white/20 */
  /* rounded-2xl shadow-xl */
}
```

### 5.2 渐变边框

```css
/* 使用 pseudo-element 实现 */
border-gradient::before {
  /* bg-gradient-to-r from-purple-500 via-blue-500 to-pink-500 */
  /* rounded-2xl opacity-50 */
}
```

### 5.3 流程阶段光效

```css
/* Framer Motion whileHover */
flow-stage:hover {
  /* scale: 1.05 */
  /* boxShadow: '0 0 30px rgba(147, 197, 253, 0.5)' */
}
```

---

## 6. Gate 检查清单

### P-G01: 需求完整性 ✅

- 技术栈明确
- 宇宙素材参数完整
- 性能指标清晰
- 页面布局完整
- 交互需求明确

### P-G02: 技术可行性 ✅

- Canvas 2D 能实现所有素材
- 性能目标可达
- Tailwind + Framer Motion 可行

### P-G03: 设计一致性 ✅

- 与 v3.0 兼容
- 核心功能保留
- 风格统一

### P-G04: 架构合理性 ✅

- Canvas 分层合理
- 粒子数量可控
- 组件职责清晰

### P-G05: 类型安全 ✅

- 所有粒子有 TypeScript interface
- Canvas 变量有明确类型

### P-G06: 性能保障 ✅

- 单一动画循环
- 降频计算策略
- 粒子池回收

### P-G07: 用户确认 ⏳

- 设计方案需要用户确认后进入 Execute 阶段

---

**状态**: DRAFT  
**下一步**: 用户确认后创建 TASKS.md 并进入 Execute