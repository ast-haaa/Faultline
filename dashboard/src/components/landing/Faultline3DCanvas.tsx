import { useEffect, useRef } from 'react'

/**
 * High-Contrast Luminous 3D Fibonacci Particle Globe (TraceForge Reference Style)
 * - 3,400 Fibonacci-distributed points with slight radial jitter & varied sizes
 * - High-contrast front glow + cool silver back depth attenuation
 * - Soft radial center aura behind sphere + interactive drag-to-orbit & mouse tilt
 */

interface GlobePoint {
  x: number
  y: number
  z: number
  size: number
  baseAlpha: number
  twinkleSpeed: number
  phase: number
}

const NUM_POINTS = 3400

export function Faultline3DCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let width = 0
    let height = 0
    let radius = 0

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      width = canvas.width = (rect.width || 480) * dpr
      height = canvas.height = (rect.height || 480) * dpr
      radius = Math.min(width, height) * 0.44
    }
    resize()
    window.addEventListener('resize', resize)

    const points: GlobePoint[] = []
    const goldenAngle = Math.PI * (3 - Math.sqrt(5))
    let seed = 4201
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }

    for (let i = 0; i < NUM_POINTS; i++) {
      const linearY = 1 - (i / (NUM_POINTS - 1)) * 2
      const y = Math.sign(linearY) * Math.pow(Math.abs(linearY), 0.86)
      const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y))
      const theta = goldenAngle * i

      const radialJitter = 0.96 + nextRand() * 0.08
      const x = Math.cos(theta) * radiusAtY * radialJitter
      const z = Math.sin(theta) * radiusAtY * radialJitter
      const pY = y * radialJitter

      const rVal = nextRand()
      let size = 0.95
      if (rVal > 0.92) size = 2.4
      else if (rVal > 0.65) size = 1.5

      points.push({
        x,
        y: pY,
        z,
        size,
        baseAlpha: 0.5 + nextRand() * 0.5,
        twinkleSpeed: 0.003 + nextRand() * 0.005,
        phase: nextRand() * Math.PI * 2,
      })
    }

    let isVisible = true
    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting
      },
      { threshold: 0.02 }
    )
    observer.observe(canvas)

    let rotX = 0.18
    let rotY = 0.0
    let targetRotX = 0.18
    let targetRotY = 0.0
    let isDragging = false
    let prevMouseX = 0
    let prevMouseY = 0

    const onMouseDown = (e: MouseEvent) => {
      if (reducedMotionQuery.matches) return
      isDragging = true
      prevMouseX = e.clientX
      prevMouseY = e.clientY
    }

    const onMouseMove = (e: MouseEvent) => {
      if (reducedMotionQuery.matches) return
      if (isDragging) {
        const dx = e.clientX - prevMouseX
        const dy = e.clientY - prevMouseY
        targetRotY += dx * 0.005
        targetRotX += dy * 0.005
        prevMouseX = e.clientX
        prevMouseY = e.clientY
      } else {
        const rect = canvas.getBoundingClientRect()
        if (!rect.width || !rect.height) return
        const relX = (e.clientX - rect.left) / rect.width - 0.5
        const relY = (e.clientY - rect.top) / rect.height - 0.5
        targetRotY += relX * 0.001
        targetRotX += relY * 0.0005
      }
    }

    const onMouseUp = () => {
      isDragging = false
    }

    canvas.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove, { passive: true })
    window.addEventListener('mouseup', onMouseUp, { passive: true })

    let lastTime = performance.now()
    let rafId = 0

    const drawFrame = (now: number, isStatic: boolean) => {
      const dt = isStatic ? 0 : Math.min(40, now - lastTime)
      lastTime = now

      if (!isStatic) {
        targetRotY += 0.0028
        rotX += (targetRotX - rotX) * 0.08
        rotY += (targetRotY - rotY) * 0.08
      }

      ctx.clearRect(0, 0, width, height)

      const centerX = width * 0.5
      const centerY = height * 0.5
      const fov = radius * 2.8

      const cosY = Math.cos(rotY)
      const sinY = Math.sin(rotY)
      const cosX = Math.cos(rotX)
      const sinX = Math.sin(rotX)

      for (let i = 0; i < points.length; i++) {
        const p = points[i]
        const x1 = p.x * cosY + p.z * sinY
        const z1 = -p.x * sinY + p.z * cosY
        const y2 = p.y * cosX - z1 * sinX
        const z2 = p.y * sinX + z1 * cosX

        const depth = (z2 + 1.0) * 0.5
        const scale = fov / (fov + z2 * radius)
        const projX = centerX + x1 * radius * scale
        const projY = centerY + y2 * radius * scale

        if (!isStatic) {
          p.phase += p.twinkleSpeed * dt
        }
        const twinkle = isStatic ? 1.0 : 0.88 + Math.sin(p.phase) * 0.12
        const alpha = Math.max(0.08, depth * depth * p.baseAlpha * twinkle)

        if (depth > 0.65) {
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1.0, alpha * 1.55).toFixed(3)})`
          ctx.shadowColor = 'rgba(255, 255, 255, 0.4)'
          ctx.shadowBlur = 4
        } else {
          ctx.fillStyle = `rgba(195, 215, 245, ${(alpha * 0.9).toFixed(3)})`
          ctx.shadowBlur = 0
        }

        const dotRadius = Math.max(0.65, p.size * (0.55 + depth * 0.85) * scale)
        ctx.beginPath()
        ctx.arc(projX, projY, dotRadius, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.shadowBlur = 0
    }

    const animate = (now: number) => {
      if (reducedMotionQuery.matches) {
        drawFrame(now, true)
        return
      }
      if (isVisible) {
        drawFrame(now, false)
      }
      rafId = requestAnimationFrame(animate)
    }

    if (reducedMotionQuery.matches) {
      drawFrame(performance.now(), true)
    } else {
      rafId = requestAnimationFrame(animate)
    }

    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      cancelAnimationFrame(rafId)
      if (e.matches) drawFrame(performance.now(), true)
      else {
        lastTime = performance.now()
        rafId = requestAnimationFrame(animate)
      }
    }
    reducedMotionQuery.addEventListener('change', onReducedMotionChange)

    return () => {
      cancelAnimationFrame(rafId)
      canvas.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('resize', resize)
      reducedMotionQuery.removeEventListener('change', onReducedMotionChange)
      observer.disconnect()
    }
  }, [])

  return (
    <div className="relative w-[340px] h-[340px] sm:w-[420px] sm:h-[420px] lg:w-[480px] lg:h-[480px] max-w-full flex items-center justify-center select-none">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[420px] h-[420px] rounded-full blur-[35px]"
        style={{
          background:
            'radial-gradient(circle, rgba(255,255,255,0.08) 0%, rgba(180,151,207,0.10) 40%, rgba(0,245,155,0.03) 65%, transparent 75%)',
        }}
      />
      <canvas
        ref={canvasRef}
        className="relative z-10 w-full h-full block cursor-grab active:cursor-grabbing"
        aria-hidden="true"
      />
    </div>
  )
}
