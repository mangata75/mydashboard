// 星辰参数类型定义（基于 Kimi 生成的 STAR_PARAMS.json）

export interface StarColor {
  hex: string
  type: string
  weight: number
}

export interface OpacityRange {
  min: number
  max: number
  twinkleVariation: number
}

export interface StarColorScheme {
  palette: StarColor[]
  opacityRange: OpacityRange
}

export interface SizeDistribution {
  min: number
  max: number
  unit: string
  distribution: 'gaussian' | 'uniform'
}

export interface TwinkleCycle {
  minDuration: number
  maxDuration: number
  unit: string
  easing: 'sine' | 'linear' | 'ease-in-out'
}

export interface Movement {
  driftSpeed: number
  driftAmplitude: number
  unit: string
}

export interface ParticleParams {
  sizeDistribution: SizeDistribution
  twinkleCycle: TwinkleCycle
  movement: Movement
}

export interface ConnectionThreshold {
  maxDistance: number
  unit: string
  maxConnections: number
}

export interface LineStyle {
  width: number
  widthVariation: number
  unit: string
}

export interface GlowEffect {
  intensity: number
  blurRadius: number
  color: string
}

export interface ConstellationRules {
  connectionThreshold: ConnectionThreshold
  lineStyle: LineStyle
  glowEffect: GlowEffect
}

export interface SpawnProbability {
  chance: number
  maxPerSecond: number
  cooldown: number
}

export interface VelocityRange {
  min: number
  max: number
  unit: string
}

export interface TrailLength {
  min: number
  max: number
  unit: string
}

export interface AngleRange {
  min: number
  max: number
  unit: string
  reference: string
}

export interface Trajectory {
  velocity: VelocityRange
  trailLength: TrailLength
  angleRange: AngleRange
}

export interface MeteorParams {
  spawnProbability: SpawnProbability
  trajectory: Trajectory
}

export interface MilkyWayGradient {
  inner: string
  middle: string
  outer: string
}

export interface Orientation {
  angle: number
  width: number
  unit: string
}

export interface MilkyWayOpacity {
  base: number
  centerIntensity: number
}

export interface MilkyWayBand {
  gradient: MilkyWayGradient
  orientation: Orientation
  opacity: MilkyWayOpacity
}

export interface StarParams {
  starColorScheme: StarColorScheme
  particleParams: ParticleParams
  constellationRules: ConstellationRules
  meteorParams: MeteorParams
  milkyWayBand: MilkyWayBand
}

// 星星实例类��
export interface Star {
  id: number
  x: number
  y: number
  size: number
  color: string
  opacity: number
  twinklePhase: number
  twinkleDuration: number
  driftOffset: { x: number; y: number }
  isBright: boolean
}

// 星座连线类型
export interface ConstellationLine {
  starA: Star
  starB: Star
  opacity: number
}

// 流星类型
export interface Meteor {
  id: number
  x: number
  y: number
  velocity: number
  angle: number
  trailLength: number
  age: number
  maxAge: number
}