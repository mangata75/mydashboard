// 宇宙元素类型定义

export interface Star {
  id: number
  x: number
  y: number
  radius: number
  baseOpacity: number
  opacity: number
  twinkleSpeed: number
  twinklePhase: number
  color: string
  distanceFactor: number // 用于视差效果
}

export interface Planet {
  id: number
  x: number
  y: number
  radius: number
  color: string
  glowColor: string
  glowRadius: number
  orbitRadius: number
  orbitSpeed: number
  orbitAngle: number
  rotationAngle: number
}

export interface DustParticle {
  id: number
  x: number
  y: number
  velocity: { x: number; y: number }
  size: number
  opacity: number
  trailLength: number
  lifetime: number
  maxLifetime: number
}

export interface OrbitParticle {
  id: number
  angle: number
  speed: number
  size: number
  opacity: number
  color: string
}

export interface OrbitRing {
  centerX: number
  centerY: number
  radiusX: number
  radiusY: number
  rotation: number
  particles: OrbitParticle[]
  targetId?: string // 关联的 UI 元素
}

export interface Comet {
  id: number
  x: number
  y: number
  velocity: { x: number; y: number }
  tailLength: number
  opacity: number
  active: boolean
  color: string
}

export interface ConstellationLine {
  starAId: number
  starBId: number
  opacity: number
}

export interface NebulaLayer {
  x: number
  y: number
  radius: number
  colorStops: { offset: number; color: string }[]
  rotationSpeed: number
  currentRotation: number
}

export interface MousePosition {
  x: number
  y: number
  active: boolean
}

export interface CanvasSize {
  width: number
  height: number
}

// 游戏状态类型
export interface CosmicState {
  stars: Star[]
  planets: Planet[]
  dust: DustParticle[]
  orbitRings: OrbitRing[]
  comets: Comet[]
  constellationLines: ConstellationLine[]
  nebulaLayers: NebulaLayer[]
  mouse: MousePosition
  canvasSize: CanvasSize
  frameCount: number
  hoveredStageId: string | null
}