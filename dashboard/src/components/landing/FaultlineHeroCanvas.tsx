import { useEffect, useRef } from 'react'

interface Node {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  color: string
  originalX: number
  originalY: number
}

interface Particle {
  nodeA: number
  nodeB: number
  progress: number
  speed: number
  color: string
}

export function FaultlineHeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationFrameId: number
    let isVisible = true
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    // Mouse coordinates
    const mouse = { x: -9999, y: -9999, radius: 140 }

    const handleMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      mouse.x = e.clientX - rect.left
      mouse.y = e.clientY - rect.top
    }

    const handleMouseLeave = () => {
      mouse.x = -9999
      mouse.y = -9999
    }

    window.addEventListener('mousemove', handleMouseMove, { passive: true })
    window.addEventListener('mouseleave', handleMouseLeave, { passive: true })

    // Viewport intersection observer to save resources
    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting
      },
      { threshold: 0.1 }
    )
    observer.observe(canvas)

    let width = 0
    let height = 0
    let nodes: Node[] = []
    let particles: Particle[] = []
    const connections: [number, number][] = []

    const initGraph = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = canvas.parentElement?.clientWidth || window.innerWidth
      height = canvas.parentElement?.clientHeight || window.innerHeight

      canvas.width = width * dpr
      canvas.height = height * dpr
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.scale(dpr, dpr)

      // Generate nodes along technical grid with jitter (branching fault lines)
      const count = Math.min(Math.floor((width * height) / 22000), 55)
      nodes = []
      particles = []
      connections.length = 0

      for (let i = 0; i < count; i++) {
        const x = Math.random() * width
        const y = Math.random() * height
        const isFaultNode = i % 8 === 0
        nodes.push({
          x,
          y,
          originalX: x,
          originalY: y,
          vx: (Math.random() - 0.5) * 0.35,
          vy: (Math.random() - 0.5) * 0.35,
          radius: isFaultNode ? 3.5 : Math.random() * 2 + 1.5,
          color: isFaultNode ? '#EF4444' : i % 3 === 0 ? '#F59E0B' : '#71717A',
        })
      }

      // Connect nearby nodes to form execution graph
      const maxDist = Math.min(width, height) * 0.28
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x
          const dy = nodes[i].y - nodes[j].y
          const dist = Math.sqrt(dx * dx + dy * dy)
          if (dist < maxDist && Math.random() > 0.4) {
            connections.push([i, j])
          }
        }
      }

      // Spawn execution signal particles along connections
      const particleCount = Math.min(connections.length, 24)
      for (let k = 0; k < particleCount; k++) {
        const connIndex = Math.floor(Math.random() * connections.length)
        const [a, b] = connections[connIndex]
        particles.push({
          nodeA: a,
          nodeB: b,
          progress: Math.random(),
          speed: 0.003 + Math.random() * 0.005,
          color: Math.random() > 0.3 ? '#F59E0B' : '#10B981',
        })
      }
    }

    initGraph()
    window.addEventListener('resize', initGraph)

    let lastTime = 0
    const render = (time: number) => {
      if (!isVisible || prefersReducedMotion) {
        animationFrameId = requestAnimationFrame(render)
        return
      }

      const dt = Math.min((time - lastTime) / 1000, 0.1)
      lastTime = time

      ctx.clearRect(0, 0, width, height)

      // 1. Update node positions with subtle drift and mouse repulsion/attraction
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i]

        // Drift
        node.x += node.vx
        node.y += node.vy

        // Bounce back from boundaries
        if (node.x < 10 || node.x > width - 10) node.vx *= -1
        if (node.y < 10 || node.y > height - 10) node.vy *= -1

        // Mouse interaction
        const mdx = mouse.x - node.x
        const mdy = mouse.y - node.y
        const mDist = Math.sqrt(mdx * mdx + mdy * mdy)
        if (mDist < mouse.radius) {
          const force = (1 - mDist / mouse.radius) * 1.5
          node.x -= (mdx / mDist) * force
          node.y -= (mdy / mDist) * force
        }
      }

      // 2. Draw connections (Faultline fractures)
      ctx.lineWidth = 1
      for (let c = 0; c < connections.length; c++) {
        const [a, b] = connections[c]
        const na = nodes[a]
        const nb = nodes[b]

        const dx = na.x - nb.x
        const dy = na.y - nb.y
        const dist = Math.sqrt(dx * dx + dy * dy)
        const alpha = Math.max(0, 1 - dist / (width * 0.28)) * 0.18

        ctx.strokeStyle = `rgba(245, 158, 11, ${alpha})`
        ctx.beginPath()
        ctx.moveTo(na.x, na.y)
        ctx.lineTo(nb.x, nb.y)
        ctx.stroke()
      }

      // 3. Draw mouse connection lines when hovering
      if (mouse.x > 0 && mouse.y > 0) {
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i]
          const dx = mouse.x - node.x
          const dy = mouse.y - node.y
          const dist = Math.sqrt(dx * dx + dy * dy)
          if (dist < mouse.radius) {
            const alpha = (1 - dist / mouse.radius) * 0.35
            ctx.strokeStyle = `rgba(251, 191, 36, ${alpha})`
            ctx.lineWidth = 1.2
            ctx.beginPath()
            ctx.moveTo(mouse.x, mouse.y)
            ctx.lineTo(node.x, node.y)
            ctx.stroke()
          }
        }
      }

      // 4. Draw moving execution signal particles along connections
      for (let p = 0; p < particles.length; p++) {
        const particle = particles[p]
        particle.progress += particle.speed

        if (particle.progress >= 1) {
          particle.progress = 0
          // Pick a random connection to hop to
          const nextConn = connections[Math.floor(Math.random() * connections.length)]
          particle.nodeA = nextConn[0]
          particle.nodeB = nextConn[1]
        }

        const na = nodes[particle.nodeA]
        const nb = nodes[particle.nodeB]
        if (!na || !nb) continue

        const px = na.x + (nb.x - na.x) * particle.progress
        const py = na.y + (nb.y - na.y) * particle.progress

        // Glowing packet halo
        ctx.fillStyle = particle.color
        ctx.shadowColor = particle.color
        ctx.shadowBlur = 8
        ctx.beginPath()
        ctx.arc(px, py, 2.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0 // reset shadow
      }

      // 5. Draw Nodes
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i]
        ctx.fillStyle = node.color
        ctx.beginPath()
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2)
        ctx.fill()

        // Subtle outer pulse for failure nodes (red)
        if (node.color === '#EF4444') {
          const pulse = (Math.sin(time * 0.004 + i) + 1) * 4 + 4
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.arc(node.x, node.y, node.radius + pulse, 0, Math.PI * 2)
          ctx.stroke()
        }
      }

      animationFrameId = requestAnimationFrame(render)
    }

    animationFrameId = requestAnimationFrame(render)

    return () => {
      cancelAnimationFrame(animationFrameId)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseleave', handleMouseLeave)
      window.removeEventListener('resize', initGraph)
      observer.disconnect()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-auto opacity-40 z-0"
      aria-hidden="true"
    />
  )
}
