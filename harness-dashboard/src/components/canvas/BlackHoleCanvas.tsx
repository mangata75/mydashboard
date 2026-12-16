import { useRef, useEffect } from 'react'
import * as THREE from 'three'

// ============== 参数 ==============

const PARAMS = {
  blackHole: {
    radius: 6,
    glowColor: '#ff0066',
  },
  accretionDisk: {
    particleCount: 1000,
    innerRadius: 12,
    outerRadius: 50,
    colors: ['#ff6600', '#9900ff', '#00ffff'],
  },
  saturn: {
    position: [80, 0, -60] as [number, number, number],
    radius: 10,
    ringInner: 14,
    ringOuter: 28,
  },
  starfield: {
    count: 800,
    radius: 800,
  },
  camera: {
    orbitRadius: 120,
    fov: 55,
  },
}

export default function BlackHoleCanvas({ className }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<{
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    renderer: THREE.WebGLRenderer
    animationId: number
  } | null>(null)

  useEffect(() => {
    if (!containerRef.current) return

    // ============== 初始化场景 ==============
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#0b0d17')
    scene.fog = new THREE.Fog('#0b0d17', 100, 600)

    const camera = new THREE.PerspectiveCamera(
      PARAMS.camera.fov,
      window.innerWidth / window.innerHeight,
      0.1,
      3000
    )
    camera.position.set(0, 40, 120)

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    containerRef.current.appendChild(renderer.domElement)

    // ============== 星空背景 ==============
    const starGeometry = new THREE.BufferGeometry()
    const starPositions = new Float32Array(PARAMS.starfield.count * 3)
    const starSizes = new Float32Array(PARAMS.starfield.count)

    for (let i = 0; i < PARAMS.starfield.count; i++) {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      const r = PARAMS.starfield.radius * (0.5 + Math.random() * 0.5)

      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      starPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta)
      starPositions[i * 3 + 2] = r * Math.cos(phi)
      starSizes[i] = 0.2 + Math.random() * 1
    }

    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
    starGeometry.setAttribute('size', new THREE.BufferAttribute(starSizes, 1))

    const starMaterial = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 1,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
    })

    const stars = new THREE.Points(starGeometry, starMaterial)
    scene.add(stars)

    // ============== 黑洞核心 ==============
    const blackHoleGeometry = new THREE.SphereGeometry(PARAMS.blackHole.radius, 64, 64)
    const blackHoleMaterial = new THREE.MeshBasicMaterial({ color: '#000000' })
    const blackHole = new THREE.Mesh(blackHoleGeometry, blackHoleMaterial)
    scene.add(blackHole)

    // 黑洞发光边缘
    const glowGeometry = new THREE.SphereGeometry(PARAMS.blackHole.radius * 1.1, 64, 64)
    const glowMaterial = new THREE.MeshBasicMaterial({
      color: PARAMS.blackHole.glowColor,
      transparent: true,
      opacity: 0.15,
      side: THREE.BackSide,
    })
    const glow = new THREE.Mesh(glowGeometry, glowMaterial)
    scene.add(glow)

    // ============== 吸积盘 ==============
    const diskGeometry = new THREE.BufferGeometry()
    const diskPositions = new Float32Array(PARAMS.accretionDisk.particleCount * 3)
    const diskColors = new Float32Array(PARAMS.accretionDisk.particleCount * 3)

    for (let i = 0; i < PARAMS.accretionDisk.particleCount; i++) {
      const angle = Math.random() * Math.PI * 2
      const r = PARAMS.accretionDisk.innerRadius + Math.random() * (PARAMS.accretionDisk.outerRadius - PARAMS.accretionDisk.innerRadius)

      diskPositions[i * 3] = Math.cos(angle) * r
      diskPositions[i * 3 + 1] = (Math.random() - 0.5) * 2
      diskPositions[i * 3 + 2] = Math.sin(angle) * r

      // 颜色渐变
      const colorIdx = Math.floor((r - PARAMS.accretionDisk.innerRadius) / (PARAMS.accretionDisk.outerRadius - PARAMS.accretionDisk.innerRadius) * 3)
      const color = new THREE.Color(PARAMS.accretionDisk.colors[Math.min(colorIdx, 2)])
      diskColors[i * 3] = color.r
      diskColors[i * 3 + 1] = color.g
      diskColors[i * 3 + 2] = color.b
    }

    diskGeometry.setAttribute('position', new THREE.BufferAttribute(diskPositions, 3))
    diskGeometry.setAttribute('color', new THREE.BufferAttribute(diskColors, 3))

    const diskMaterial = new THREE.PointsMaterial({
      size: 0.15,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.8,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
    })

    const disk = new THREE.Points(diskGeometry, diskMaterial)
    disk.rotation.x = 0.4
    scene.add(disk)

    // ============== 土星 ==============
    const saturnGroup = new THREE.Group()
    saturnGroup.position.set(...PARAMS.saturn.position)

    const planetGeometry = new THREE.SphereGeometry(PARAMS.saturn.radius, 64, 64)
    const planetMaterial = new THREE.MeshStandardMaterial({ color: '#e8d5b7' })
    const planet = new THREE.Mesh(planetGeometry, planetMaterial)
    saturnGroup.add(planet)

    // 星环
    const ringGeometry = new THREE.BufferGeometry()
    const ringPositions = new Float32Array(200 * 3)

    for (let i = 0; i < 200; i++) {
      const angle = Math.random() * Math.PI * 2
      const r = PARAMS.saturn.ringInner + Math.random() * (PARAMS.saturn.ringOuter - PARAMS.saturn.ringInner)

      ringPositions[i * 3] = Math.cos(angle) * r
      ringPositions[i * 3 + 1] = (Math.random() - 0.5) * 0.5
      ringPositions[i * 3 + 2] = Math.sin(angle) * r
    }

    ringGeometry.setAttribute('position', new THREE.BufferAttribute(ringPositions, 3))

    const ringMaterial = new THREE.PointsMaterial({
      color: '#d4c4a8',
      size: 0.5,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
    })

    const ring = new THREE.Points(ringGeometry, ringMaterial)
    saturnGroup.add(ring)

    scene.add(saturnGroup)

    // ============== 光照 ==============
    const ambientLight = new THREE.AmbientLight('#1a1a2e', 0.4)
    scene.add(ambientLight)

    const pointLight1 = new THREE.PointLight('#ff0066', 3.5, 200)
    pointLight1.position.set(0, 0, 0)
    scene.add(pointLight1)

    const pointLight2 = new THREE.PointLight('#fff8dc', 2, 300)
    pointLight2.position.set(120, 50, -100)
    scene.add(pointLight2)

    // ============== 动画循环 ==============
    let time = 0

    const animate = () => {
      time += 0.01

      // 相机环绕
      const angle = time * 0.1
      camera.position.x = Math.sin(angle) * PARAMS.camera.orbitRadius * 0.5
      camera.position.z = Math.cos(angle) * PARAMS.camera.orbitRadius + 50
      camera.position.y = 40 + Math.sin(time * 0.5) * 10
      camera.lookAt(0, 0, 0)

      // 星空旋转
      stars.rotation.y += 0.0001

      // 吸积盘旋转
      disk.rotation.y += 0.001

      // 土星旋转
      saturnGroup.rotation.y += 0.001

      renderer.render(scene, camera)
      sceneRef.current!.animationId = requestAnimationFrame(animate)
    }

    sceneRef.current = { scene, camera, renderer, animationId: 0 }
    animate()

    // ============== 窗口调整 ==============
    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight
      camera.updateProjectionMatrix()
      renderer.setSize(window.innerWidth, window.innerHeight)
    }

    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      if (sceneRef.current) {
        cancelAnimationFrame(sceneRef.current.animationId)
        sceneRef.current.renderer.dispose()
        containerRef.current?.removeChild(sceneRef.current.renderer.domElement)
      }
    }
  }, [])

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 ${className || ''}`}
      style={{ zIndex: 0 }}
    />
  )
}