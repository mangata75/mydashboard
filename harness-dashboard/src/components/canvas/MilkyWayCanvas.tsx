import { useRef, useEffect } from 'react'
import * as THREE from 'three'

// ============== 银河参数（自行设计）==============

const PARAMS = {
  galaxy: {
    starCount: 3000,
    radius: 400,
    thickness: 50,
    arms: 3,
    armAngle: 0.5,
    rotationSpeed: 0.0002,
    colors: ['#ffffff', '#fff4e6', '#e6f4ff', '#ffe9f0', '#ffd700'],
  },
  nebula: {
    count: 15,
    colors: ['#ff6b9d', '#c44569', '#6b5b95', '#3b82f6', '#10b981'],
    minSize: 50,
    maxSize: 150,
  },
  planets: [
    { radius: 15, color: '#f59e0b', position: [-200, 50, 100], orbitSpeed: 0.002 },
    { radius: 10, color: '#3b82f6', position: [250, -30, -150], orbitSpeed: -0.0015 },
    { radius: 8, color: '#10b981', position: [180, 80, 200], orbitSpeed: 0.001 },
  ],
  camera: {
    position: [0, 200, 500],
    lookAt: [0, 0, 0],
    fov: 60,
    orbitSpeed: 0.0001,
  },
}

export default function MilkyWayCanvas({ className }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<{
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    renderer: THREE.WebGLRenderer
    animationId: number
    galaxy: THREE.Points
    nebulae: THREE.Mesh[]
    planets: THREE.Mesh[]
  } | null>(null)

  useEffect(() => {
    if (!containerRef.current) return

    // ============== 初始化场景 ==============
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#0a0a1a')

    const camera = new THREE.PerspectiveCamera(
      PARAMS.camera.fov,
      window.innerWidth / window.innerHeight,
      0.1,
      2000
    )
    camera.position.set(PARAMS.camera.position[0], PARAMS.camera.position[1], PARAMS.camera.position[2])
    camera.lookAt(PARAMS.camera.lookAt[0], PARAMS.camera.lookAt[1], PARAMS.camera.lookAt[2])

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    containerRef.current.appendChild(renderer.domElement)

    // ============== 银河星系 ==============
    const galaxyGeometry = new THREE.BufferGeometry()
    const positions = new Float32Array(PARAMS.galaxy.starCount * 3)
    const colors = new Float32Array(PARAMS.galaxy.starCount * 3)
    const sizes = new Float32Array(PARAMS.galaxy.starCount)

    for (let i = 0; i < PARAMS.galaxy.starCount; i++) {
      // 螺旋臂分布
      const armIndex = i % PARAMS.galaxy.arms
      const armAngleOffset = (armIndex / PARAMS.galaxy.arms) * Math.PI * 2
      
      const radius = Math.random() * PARAMS.galaxy.radius
      const spinAngle = radius * PARAMS.galaxy.armAngle
      const angle = armAngleOffset + spinAngle + Math.random() * 0.5

      // 添加一些随机偏移
      const randomX = (Math.random() - 0.5) * PARAMS.galaxy.thickness
      const randomY = (Math.random() - 0.5) * PARAMS.galaxy.thickness * 0.5
      const randomZ = (Math.random() - 0.5) * PARAMS.galaxy.thickness

      positions[i * 3] = Math.cos(angle) * radius + randomX
      positions[i * 3 + 1] = randomY
      positions[i * 3 + 2] = Math.sin(angle) * radius + randomZ

      // 颜色：中心偏黄，外围偏蓝/白
      const colorIndex = Math.floor(Math.random() * PARAMS.galaxy.colors.length)
      const color = new THREE.Color(PARAMS.galaxy.colors[colorIndex])
      colors[i * 3] = color.r
      colors[i * 3 + 1] = color.g
      colors[i * 3 + 2] = color.b

      // 大小：中心星星更大
      sizes[i] = (1 - radius / PARAMS.galaxy.radius) * 3 + 0.5 + Math.random() * 1
    }

    galaxyGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    galaxyGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    galaxyGeometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1))

    const galaxyMaterial = new THREE.PointsMaterial({
      size: 2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
    })

    const galaxy = new THREE.Points(galaxyGeometry, galaxyMaterial)
    galaxy.rotation.x = Math.PI * 0.4 // 倾斜角度，让银河带可见
    scene.add(galaxy)

    // ============== 星云 ==============
    const nebulae: THREE.Mesh[] = []
    PARAMS.nebula.colors.forEach((color) => {
      const nebulaGeometry = new THREE.SphereGeometry(
        PARAMS.nebula.minSize + Math.random() * (PARAMS.nebula.maxSize - PARAMS.nebula.minSize),
        32, 32
      )
      
      const nebulaMaterial = new THREE.MeshBasicMaterial({
        color: color,
        transparent: true,
        opacity: 0.15 + Math.random() * 0.15,
        side: THREE.BackSide,
      })
      
      const nebula = new THREE.Mesh(nebulaGeometry, nebulaMaterial)
      nebula.position.set(
        (Math.random() - 0.5) * 600,
        (Math.random() - 0.5) * 100,
        (Math.random() - 0.5) * 600
      )
      nebulae.push(nebula)
      scene.add(nebula)
    })

    // ============== 行星 ==============
    const planets: THREE.Mesh[] = []
    PARAMS.planets.forEach((planetData) => {
      const geometry = new THREE.SphereGeometry(planetData.radius, 64, 64)
      const material = new THREE.MeshStandardMaterial({
        color: planetData.color,
        emissive: planetData.color,
        emissiveIntensity: 0.2,
      })
      const planet = new THREE.Mesh(geometry, material)
      planet.position.set(planetData.position[0], planetData.position[1], planetData.position[2])
      planets.push(planet)
      scene.add(planet)

      // 行星光晕
      const glowGeometry = new THREE.SphereGeometry(planetData.radius * 1.3, 32, 32)
      const glowMaterial = new THREE.MeshBasicMaterial({
        color: planetData.color,
        transparent: true,
        opacity: 0.3,
        side: THREE.BackSide,
      })
      const glow = new THREE.Mesh(glowGeometry, glowMaterial)
      glow.position.set(planetData.position[0], planetData.position[1], planetData.position[2])
      scene.add(glow)
    })

    // ============== 背景星空 ==============
    const bgStarGeometry = new THREE.BufferGeometry()
    const bgStarCount = 500
    const bgPositions = new Float32Array(bgStarCount * 3)

    for (let i = 0; i < bgStarCount; i++) {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      const r = 800 + Math.random() * 200

      bgPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      bgPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta)
      bgPositions[i * 3 + 2] = r * Math.cos(phi)
    }

    bgStarGeometry.setAttribute('position', new THREE.BufferAttribute(bgPositions, 3))

    const bgStarMaterial = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 1,
      transparent: true,
      opacity: 0.7,
    })

    const bgStars = new THREE.Points(bgStarGeometry, bgStarMaterial)
    scene.add(bgStars)

    // ============== 光照 ==============
    const ambientLight = new THREE.AmbientLight('#1a1a2e', 0.3)
    scene.add(ambientLight)

    // 银河中心光源
    const centerLight = new THREE.PointLight('#ffd700', 2, 300)
    centerLight.position.set(0, 0, 0)
    scene.add(centerLight)

    // ============== 动画循环 ==============
    let time = 0

    const animate = () => {
      time += 0.01

      // 银河旋转
      galaxy.rotation.y += PARAMS.galaxy.rotationSpeed

      // 星云缓慢移动
      nebulae.forEach((nebula, idx) => {
        nebula.position.x += Math.sin(time * 0.5 + idx) * 0.2
        nebula.position.z += Math.cos(time * 0.5 + idx) * 0.2
      })

      // 行星旋转
      planets.forEach((planet, idx) => {
        const speed = PARAMS.planets[idx].orbitSpeed
        const originalPos = PARAMS.planets[idx].position
        const orbitRadius = Math.sqrt(originalPos[0] ** 2 + originalPos[2] ** 2)
        const angle = time * speed
        planet.position.x = Math.cos(angle) * orbitRadius
        planet.position.z = Math.sin(angle) * orbitRadius
        planet.rotation.y += 0.01
      })

      // 相机缓慢环绕
      camera.position.x = Math.sin(time * PARAMS.camera.orbitSpeed) * 100
      camera.position.z = PARAMS.camera.position[2] + Math.cos(time * PARAMS.camera.orbitSpeed) * 50
      camera.lookAt(0, 0, 0)

      renderer.render(scene, camera)
      sceneRef.current!.animationId = requestAnimationFrame(animate)
    }

    sceneRef.current = { scene, camera, renderer, animationId: 0, galaxy, nebulae, planets }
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