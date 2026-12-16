# Harness Dashboard v5.0 - 设计文档

> 版本: 5.0.0  
> 创建时间: 2026-05-12  
> 主题: 星辰 (Stars/Constellations)  
> 素材来源: Kimi-K2.5 AI 生成

---

## 1. 星辰参数（Kimi 生成）

详见 `docs/STAR_PARAMS.json`

### 1.1 星星配色

| 颜色 | HEX | 类型 | 权重 |
|------|-----|------|------|
| 纯白 | #FFFFFF | pure_white | 40% |
| 暖光 | #FFE9C4 | warm_glow | 25% |
| 冰蓝 | #D4FBFF | ice_blue | 20% |
| 金星 | #FFD700 | golden_star | 10% |
| 玫瑰 | #FFB6C1 | soft_rose | 5% |

### 1.2 粒子参数

- **大小**: 0.8 - 2.5 px（高斯分布）
- **闪烁周期**: 2.5 - 6.0 秒
- **漂移速度**: 0.03 px/frame

### 1.3 星座连线

- **距离阈值**: 130 px
- **线条粗细**: 0.8 ± 0.4 px
- **发光强度**: 25%

### 1.4 流星

- **触发概率**: 0.6% / frame
- **速度**: 10-16 px/frame
- **拖尾长度**: 90-140 px
- **角度**: -35° 到 +35°

### 1.5 银河带

- **内色**: #2d1b4e（深紫）
- **中色**: #5d4e75（灰紫）
- **外色**: #e6e6fa（淡紫）
- **角度**: 32°

---

## 2. Canvas 组件架构

```
StarField (主容器)
├── MilkyWayLayer (银河带背景)
├── DistantStarsLayer (远星层 - 静态)
├── TwinklingStarsLayer (闪烁星层)
├── ConstellationLayer (星座连线层)
├── BrightStarsLayer (主星层 - 光芒)
└── MeteorLayer (流星层 - 触发)
```

---

## 3. 性能优化

| 策略 | 实现 |
|------|------|
| 分层绘制 | 6 层 Canvas，各层独立刷新率 |
| 离屏 Canvas | 静态层预渲染到离屏 Canvas |
| requestAnimationFrame | 60fps 循环 |
| 星座连线缓存 | 每 30 帧重新计算 |

---

## 4. 交互设计

| 交互 | 效果 |
|------|------|
| 鼠标移动 | 星星视差（漂移幅度 ±50px） |
| 悬停星座 | 连线亮度提升 50% |
| 流星划过 | 拖尾粒子逐渐消失 |

---

## 5. React 组件结构

```tsx
<HomePage>
  <StarField>
    <MilkyWayCanvas />
    <StarsCanvas />
    <ConstellationCanvas />
    <MeteorCanvas />
  </StarField>
  
  <ContentLayer>
    <Header />
    <FlowStages />
    <ProjectTree />
    <ChatPanel />
    <ActionButtons />
  </ContentLayer>
</HomePage>
```

---

## 6. 技术实现

### 6.1 Canvas 绘制流程

```typescript
// 每帧绘制
function animate(timestamp: number) {
  ctx.clearRect(0, 0, width, height)
  
  // 1. 绘制银河带（静态，仅初始化时）
  drawMilkyWay()
  
  // 2. 绘制远星（静态）
  drawDistantStars()
  
  // 3. 绘制闪烁星（更新闪烁状态）
  drawTwinklingStars(timestamp)
  
  // 4. 绘制星座连线（每 30 帧更新）
  if (frameCount % 30 === 0) updateConstellations()
  drawConstellations()
  
  // 5. 绘制流星（触发检测）
  updateMeteors()
  drawMeteors()
  
  requestAnimationFrame(animate)
}
```

---

## 7. 验收标准

| Gate | 检查项 |
|------|--------|
| D-G01 | 参数 JSON 可解析 |
| D-G02 | Canvas 分层合理 |
| D-G03 | 性能目标可达（60fps） |
| D-G04 | 组件结构清晰 |
| D-G05 | 交互设计完整 |