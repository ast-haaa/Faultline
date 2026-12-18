import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { WorkflowGraph } from '../../types'

type GraphNode = WorkflowGraph['nodes'][number]

interface Props {
  graph: WorkflowGraph | null
  height: number
  selectedNode: string
  onSelect: (node: GraphNode) => void
  fallback: ReactNode
}

function textSprite(text: string, accent: string): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 96
  const context = canvas.getContext('2d')
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.font = '600 28px Inter, Segoe UI, sans-serif'
    context.fillStyle = accent
    context.fillText(text.slice(0, 34), 16, 58)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(3.4, 0.64, 1)
  return sprite
}

export function ExecutionTopology3D({ graph, height, selectedNode, onSelect, fallback }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<{ name: string; x: number; y: number } | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const selectedRef = useRef(selectedNode)
  selectedRef.current = selectedNode

  const nodeMap = useMemo(() => new Map(graph?.nodes.map(node => [node.id, node]) ?? []), [graph])

  useEffect(() => {
    if (!graph || graph.nodes.length === 0 || !hostRef.current)
      return

    const host = hostRef.current
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    }
    catch {
      setUnsupported(true)
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(host.clientWidth, height)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.FogExp2(0x090a0c, 0.028)

    const camera = new THREE.PerspectiveCamera(42, host.clientWidth / height, 0.1, 100)
    camera.position.set(8, 7, 11)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.minDistance = 5
    controls.maxDistance = 28
    controls.enablePan = true
    controls.target.set(2.5, 0, 0)

    scene.add(new THREE.HemisphereLight(0xffffff, 0x171a22, 1.25))
    const key = new THREE.DirectionalLight(0xffffff, 1.8)
    key.position.set(8, 12, 8)
    scene.add(key)

    const incoming = new Map(graph.nodes.map(node => [node.id, [] as string[]]))
    const outgoing = new Map(graph.nodes.map(node => [node.id, [] as string[]]))
    for (const edge of graph.edges) {
      outgoing.get(edge.source)?.push(edge.target)
      incoming.get(edge.target)?.push(edge.source)
    }

    const rank = new Map<string, number>()
    const visiting = new Set<string>()
    const getRank = (id: string): number => {
      if (rank.has(id))
        return rank.get(id)!
      if (visiting.has(id))
        return 0
      visiting.add(id)
      const parents = incoming.get(id) ?? []
      const value = parents.length ? Math.max(...parents.map(parent => getRank(parent) + 1)) : 0
      visiting.delete(id)
      rank.set(id, value)
      return value
    }
    graph.nodes.forEach(node => getRank(node.id))

    const layers = new Map<number, GraphNode[]>()
    graph.nodes.forEach(node => {
      const r = rank.get(node.id) ?? 0
      const list = layers.get(r) ?? []
      list.push(node)
      layers.set(r, list)
    })

    const positions = new Map<string, THREE.Vector3>()
    const sortedRanks = [...layers.keys()].sort((a, b) => a - b)
    sortedRanks.forEach(rankValue => {
      const nodes = layers.get(rankValue) ?? []
      const offset = (nodes.length - 1) / 2
      nodes.forEach((node, index) => {
        positions.set(node.id, new THREE.Vector3(rankValue * 3.15 - 3.1, (index - offset) * 2.05, ((index % 2) - 0.5) * 0.75))
      })
    })

    const meshMap = new Map<string, THREE.Mesh>()
    const particles: THREE.Mesh[] = []
    const nodeMapLocal = new Map(graph.nodes.map(node => [node.id, node]))

    graph.nodes.forEach(node => {
      const position = positions.get(node.id)!
      const failed = node.status === 'failed' || Boolean(node.error)
      const running = node.status === 'running'
      const color = failed ? 0xef4444 : running ? 0x60a5fa : node.type.toLowerCase().includes('tool') ? 0xa78bfa : 0xe4e4e7

      const geometry = new THREE.BoxGeometry(1.05, 0.72, 0.22)
      const material = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.35,
        metalness: 0.25,
        emissive: failed ? 0x7f1d1d : running ? 0x1e3a5f : 0x0a0a0a,
        emissiveIntensity: failed || running ? 0.65 : 0.12,
      })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.copy(position)
      mesh.userData.nodeId = node.id
      scene.add(mesh)
      meshMap.set(node.id, mesh)

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.62, 0.018, 8, 32),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: selectedRef.current === node.id ? 0.95 : 0.35 }),
      )
      ring.position.copy(position)
      ring.rotation.x = Math.PI / 2
      scene.add(ring)

      const label = textSprite(node.name, '#f4f4f6')
      label.position.set(position.x, position.y + 0.72, position.z)
      scene.add(label)
    })

    graph.edges.forEach(edge => {
      const source = positions.get(edge.source)
      const target = positions.get(edge.target)
      if (!source || !target)
        return
      const middle = new THREE.Vector3().addVectors(source, target).multiplyScalar(0.5)
      middle.z += 0.35
      const curve = new THREE.QuadraticBezierCurve3(source, middle, target)
      const targetNode = nodeMapLocal.get(edge.target)
      const failed = targetNode?.status === 'failed' || Boolean(targetNode?.error)
      const running = targetNode?.status === 'running'
      const edgeColor = failed ? 0xef4444 : running ? 0x60a5fa : 0x71717a
      const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(32))
      const material = new THREE.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: failed ? 0.95 : 0.48 })
      scene.add(new THREE.Line(geometry, material))

      if (running || failed) {
        const particle = new THREE.Mesh(
          new THREE.SphereGeometry(0.045, 8, 8),
          new THREE.MeshBasicMaterial({ color: edgeColor }),
        )
        particle.userData.curve = curve
        particle.userData.offset = Math.random()
        scene.add(particle)
        particles.push(particle)
      }
    })

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const onPointerMove = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hit = raycaster.intersectObjects([...meshMap.values()], false)[0]
      if (!hit) {
        setHover(null)
        renderer.domElement.style.cursor = 'grab'
        return
      }
      const id = hit.object.userData.nodeId as string
      const node = nodeMap.get(id)
      if (node) {
        setHover({ name: node.name, x: event.clientX - rect.left, y: event.clientY - rect.top })
        renderer.domElement.style.cursor = 'pointer'
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hit = raycaster.intersectObjects([...meshMap.values()], false)[0]
      if (hit) {
        const node = nodeMap.get(hit.object.userData.nodeId as string)
        if (node)
          onSelect(node)
      }
    }
    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)

    const clock = new THREE.Clock()
    let frame = 0
    const animate = () => {
      frame = requestAnimationFrame(animate)
      const elapsed = clock.getElapsedTime()
      particles.forEach(particle => {
        const curve = particle.userData.curve as THREE.QuadraticBezierCurve3
        particle.position.copy(curve.getPoint((elapsed * 0.18 + particle.userData.offset) % 1))
      })
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    const resize = () => {
      if (!host.clientWidth)
        return
      camera.aspect = host.clientWidth / height
      camera.updateProjectionMatrix()
      renderer.setSize(host.clientWidth, height)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      controls.dispose()
      scene.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
          object.geometry?.dispose()
          const materials = Array.isArray(object.material) ? object.material : [object.material]
          materials.forEach(material => material?.dispose())
        }
        if (object instanceof THREE.Sprite)
          object.material.map?.dispose()
      })
      renderer.dispose()
      host.removeChild(renderer.domElement)
    }
  }, [graph, height, nodeMap, onSelect])

  if (!graph || graph.nodes.length === 0)
    return <>{fallback}</>
  if (unsupported)
    return <>{fallback}</>

  return (
    <div ref={hostRef} className="relative h-full w-full overflow-hidden" style={{ height }}>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 text-center text-[11px] text-fg-subtle">
        Drag to orbit · scroll to zoom · right-drag to pan
      </div>
      {hover && (
        <div
          className="pointer-events-none absolute z-20 max-w-56 truncate rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-[12px] font-medium text-fg shadow-pop"
          style={{ left: hover.x + 10, top: hover.y + 10 }}
        >
          {hover.name}
        </div>
      )}
    </div>
  )
}
