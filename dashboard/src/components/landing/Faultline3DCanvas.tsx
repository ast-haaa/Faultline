import { useEffect, useRef } from 'react'

/**
 * Faultline Signature 3D Graphic — Orbital Anomaly
 *
 * A scientific, precision-engineered 3D particle visualization:
 * - A clearly defined spherical core of ~2,600 fine white and silver particles
 *   that strictly maintains its recognizable spherical shape throughout.
 * - Three elegant elliptical orbital paths surrounding the core at distinct angles.
 * - Luminous particles continuously gliding along these trajectories.
 * - A subtle localized anomaly on one orbital trajectory that periodically triggers
 *   a restrained red pulse (#EF4444) and causes nearby particles to gently deflect
 *   before returning to their stable path.
 * - Soft atmospheric white glow around the core with realistic depth & transparency.
 * - Slow, continuous rotation and gentle cursor-responsive parallax.
 */

interface CoreParticle {
  phi: number
  theta: number
  baseRadius: number
  size: number
  brightness: number
  jitterPhase: number
}

interface OrbitPath {
  id: string
  radiusX: number
  radiusY: number
  tiltX: number
  tiltY: number
  tiltZ: number
  rotSpeed: number
  particleCount: number
  isAnomalous?: boolean
  beacons: {
    offset: number
    speed: number
    size: number
  }[]
}

interface DustParticle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  size: number
  alpha: number
}

export function Faultline3DCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationFrameId: number
    let isVisible = true
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    // Smooth cursor-responsive parallax state
    const mouse = {
      x: 0,
      y: 0,
      targetRotX: 0.12,
      targetRotY: 0.25,
      currentRotX: 0.12,
      currentRotY: 0.25,
    }

    const handleMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1
      mouse.x = nx
      mouse.y = ny
      mouse.targetRotY = 0.25 + nx * 0.35
      mouse.targetRotX = 0.12 - ny * 0.25
    }

    window.addEventListener('mousemove', handleMouseMove, { passive: true })

    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting
      },
      { threshold: 0.05 }
    )
    observer.observe(canvas)

    let width = 0
    let height = 0
    let coreParticles: CoreParticle[] = []
    let orbits: OrbitPath[] = []
    let dustParticles: DustParticle[] = []

    // 3D rotation helper
    const rotate3D = (
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number
    ): [number, number, number] => {
      // Rotate X
      const cx = Math.cos(rx)
      const sx = Math.sin(rx)
      const y1 = y * cx - z * sx
      const z1 = y * sx + z * cx

      // Rotate Y
      const cy = Math.cos(ry)
      const sy = Math.sin(ry)
      const x2 = x * cy + z1 * sy
      const z2 = -x * sy + z1 * cy

      // Rotate Z
      const cz = Math.cos(rz)
      const sz = Math.sin(rz)
      const x3 = x2 * cz - y1 * sz
      const y3 = x2 * sz + y1 * cz

      return [x3, y3, z2]
    }

    const initScene = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = canvas.parentElement?.clientWidth || 580
      height = canvas.parentElement?.clientHeight || 580

      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.scale(dpr, dpr)

      coreParticles = []
      orbits = []
      dustParticles = []

      // Core sphere dimensions: precise, defined, non-distorted
      const minDim = Math.min(width, height)
      const coreRadius = minDim * 0.27

      // 1. High-Density Fibonacci Spherical Core (~2,600 particles)
      const numParticles = 2600
      const goldenAngle = Math.PI * (3 - Math.sqrt(5))

      for (let i = 0; i < numParticles; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / numParticles)
        const theta = goldenAngle * i

        // Subtle volumetric jitter (+- 3.5%) keeping the sphere crisp and defined
        const baseRadius = coreRadius + (Math.random() - 0.5) * (coreRadius * 0.07)
        const brightness = 0.35 + Math.random() * 0.6
        const size = Math.random() * 0.95 + 0.65

        coreParticles.push({
          phi,
          theta,
          baseRadius,
          size,
          brightness,
          jitterPhase: Math.random() * Math.PI * 2,
        })
      }

      // 2. Three Elegant Elliptical Orbital Paths
      orbits = [
        // Orbit 1: Upper inclined trajectory (clean, stable)
        {
          id: 'orbit-alpha',
          radiusX: coreRadius * 1.48,
          radiusY: coreRadius * 1.42,
          tiltX: 0.58,
          tiltY: 0.28,
          tiltZ: 0.18,
          rotSpeed: 0.0022,
          particleCount: 160,
          isAnomalous: false,
          beacons: [
            { offset: 0, speed: 0.012, size: 2.6 },
            { offset: Math.PI, speed: 0.012, size: 2.2 },
          ],
        },
        // Orbit 2: Deep counter-tilt trajectory (clean, stable)
        {
          id: 'orbit-beta',
          radiusX: coreRadius * 1.78,
          radiusY: coreRadius * 1.7,
          tiltX: -0.68,
          tiltY: 0.82,
          tiltZ: -0.32,
          rotSpeed: -0.0018,
          particleCount: 190,
          isAnomalous: false,
          beacons: [
            { offset: 1.5, speed: -0.01, size: 2.8 },
            { offset: 4.6, speed: -0.01, size: 2.3 },
          ],
        },
        // Orbit 3: Monitored telemetry trajectory (SUBJECT TO LOCALIZED ANOMALY)
        {
          id: 'orbit-anomaly',
          radiusX: coreRadius * 1.62,
          radiusY: coreRadius * 1.54,
          tiltX: 0.32,
          tiltY: -0.74,
          tiltZ: 0.45,
          rotSpeed: 0.0028,
          particleCount: 220,
          isAnomalous: true,
          beacons: [
            { offset: 2.4, speed: 0.014, size: 3.0 },
            { offset: 5.5, speed: 0.014, size: 2.4 },
          ],
        },
      ]

      // 3. Subtle Ambient Dust Speckles
      for (let i = 0; i < 90; i++) {
        dustParticles.push({
          x: (Math.random() - 0.5) * 800,
          y: (Math.random() - 0.5) * 800,
          z: (Math.random() - 0.5) * 500,
          vx: (Math.random() - 0.5) * 0.08,
          vy: (Math.random() - 0.5) * 0.08,
          vz: (Math.random() - 0.5) * 0.08,
          size: Math.random() * 0.9 + 0.45,
          alpha: Math.random() * 0.18 + 0.05,
        })
      }
    }

    initScene()
    window.addEventListener('resize', initScene)

    const startTime = performance.now()

    const render = () => {
      if (!isVisible) {
        animationFrameId = requestAnimationFrame(render)
        return
      }

      const elapsed = (performance.now() - startTime) * 0.001
      const effectiveElapsed = prefersReducedMotion ? elapsed * 0.15 : elapsed

      ctx.clearRect(0, 0, width, height)

      // Mouse parallax smooth interpolation
      mouse.currentRotX += (mouse.targetRotX - mouse.currentRotX) * 0.04
      mouse.currentRotY += (mouse.targetRotY - mouse.currentRotY) * 0.04

      const coreRotX = mouse.currentRotX
      const coreRotY = effectiveElapsed * 0.14 + mouse.currentRotY
      const coreRotZ = 0.06

      const cx = width * 0.5
      const cy = height * 0.5
      const fov = 580
      const cameraDist = 660

      const minDim = Math.min(width, height)
      const coreRadius = minDim * 0.27

      // ========================================================
      // ANOMALY CYCLE ON ORBIT 3
      // Period: 5.8 seconds.
      // - 0s to 3.8s: Normal telemetry & stable trajectory
      // - 3.8s to 5.4s: Localized disturbance & restrained red pulse
      // - 5.4s to 5.8s: Recovery and realignment
      // ========================================================
      const anomalyCyclePeriod = 5.8
      const cycleTime = effectiveElapsed % anomalyCyclePeriod
      const isAnomalyActive = cycleTime >= 3.8 && cycleTime <= 5.4
      const anomalyProgress = isAnomalyActive ? (cycleTime - 3.8) / 1.6 : 0

      // Intensity curve of anomaly: smooth rise, peak, fade
      const anomalyIntensity = isAnomalyActive
        ? Math.sin(anomalyProgress * Math.PI)
        : 0

      // Angle on orbit-anomaly where the fault occurs
      const anomalyAngle = 2.15

      // 1. Soft Core White Glow (Precision Atmospheric Bloom)
      const coreGlow = ctx.createRadialGradient(cx, cy, 15, cx, cy, coreRadius * 1.35)
      coreGlow.addColorStop(0, 'rgba(245, 245, 245, 0.09)')
      coreGlow.addColorStop(0.4, 'rgba(245, 245, 245, 0.03)')
      coreGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = coreGlow
      ctx.beginPath()
      ctx.arc(cx, cy, coreRadius * 1.35, 0, Math.PI * 2)
      ctx.fill()

      // Point collection for painter-sort (depth rendering)
      interface ProjectedPoint {
        x: number
        y: number
        z: number
        size: number
        alpha: number
        isRed?: boolean
        halo?: boolean
      }

      const points: ProjectedPoint[] = []

      // 2. Project Ambient Dust
      for (let i = 0; i < dustParticles.length; i++) {
        const d = dustParticles[i]
        d.x += d.vx
        d.y += d.vy
        d.z += d.vz

        if (d.x < -400) d.x = 400
        if (d.x > 400) d.x = -400
        if (d.y < -400) d.y = 400
        if (d.y > 400) d.y = -400
        if (d.z < -250) d.z = 250
        if (d.z > 250) d.z = -250

        const [rx, ry, rz] = rotate3D(d.x, d.y, d.z, coreRotX * 0.25, coreRotY * 0.25, 0)
        const zDepth = rz + cameraDist
        if (zDepth <= 40) continue

        const scale = fov / zDepth
        points.push({
          x: cx + rx * scale,
          y: cy + ry * scale,
          z: zDepth,
          size: d.size * scale * 0.8,
          alpha: d.alpha * scale,
        })
      }

      // 3. Project Spherical Core Particles
      // Spherical shape is strictly maintained; no explosion or collapse
      for (let i = 0; i < coreParticles.length; i++) {
        const p = coreParticles[i]

        const r = p.baseRadius
        const bx = r * Math.sin(p.phi) * Math.cos(p.theta)
        const by = r * Math.sin(p.phi) * Math.sin(p.theta)
        const bz = r * Math.cos(p.phi)

        const [rx, ry, rz] = rotate3D(bx, by, bz, coreRotX, coreRotY, coreRotZ)
        const zDepth = rz + cameraDist
        if (zDepth <= 40) continue

        const scale = fov / zDepth

        // Depth-based transparency: foreground brighter, rear softer
        const depthFactor = Math.max(0.18, Math.min(1.18, (rz + coreRadius) / (coreRadius * 2)))
        let alpha = p.brightness * depthFactor

        // Faint core telemetry ping if near anomaly angle
        let isRed = false
        if (anomalyIntensity > 0.2) {
          const coreAngle = Math.atan2(by, bx)
          const angleDiff = Math.abs(coreAngle - (anomalyAngle - Math.PI))
          if (angleDiff < 0.28 && Math.random() < 0.08) {
            isRed = true
            alpha = Math.min(1.0, alpha + 0.35)
          }
        }

        points.push({
          x: cx + rx * scale,
          y: cy + ry * scale,
          z: zDepth,
          size: p.size * scale * 1.05,
          alpha: Math.min(1.0, alpha * 0.95),
          isRed,
        })
      }

      // Anomaly Coordinates on Canvas for Reticle / Wave rendering
      let anomalyScreenX = 0
      let anomalyScreenY = 0
      let anomalyScreenScale = 1
      let anomalyScreenZ = 0
      let hasAnomalyPoint = false

      // 4. Project Orbital Paths & Traveling Beacons
      for (let o = 0; o < orbits.length; o++) {
        const orbit = orbits[o]
        const orbitRotX = coreRotX + orbit.tiltX
        const orbitRotY = coreRotY + effectiveElapsed * orbit.rotSpeed * 50 + orbit.tiltY
        const orbitRotZ = orbit.tiltZ

        // Draw dotted orbital trajectory
        for (let j = 0; j < orbit.particleCount; j++) {
          const angle = (j / orbit.particleCount) * Math.PI * 2
          let ox = orbit.radiusX * Math.cos(angle)
          let oy = orbit.radiusY * Math.sin(angle)
          let oz = 0

          let isParticleAnomalous = false

          // Apply localized disturbance if this is the anomalous orbit
          if (orbit.isAnomalous && anomalyIntensity > 0) {
            const angleDist = Math.abs(Math.sin((angle - anomalyAngle) * 0.5))
            if (angleDist < 0.22) {
              // Localized deflection vector
              const disturbance = (1 - angleDist / 0.22) * anomalyIntensity * 16
              const jitter = (Math.random() - 0.5) * anomalyIntensity * 4
              ox += Math.cos(angle) * (disturbance + jitter)
              oy += Math.sin(angle) * (disturbance + jitter)
              oz += (Math.random() - 0.5) * disturbance * 0.8
              isParticleAnomalous = angleDist < 0.08
            }
          }

          const [rx, ry, rz] = rotate3D(ox, oy, oz, orbitRotX, orbitRotY, orbitRotZ)
          const zDepth = rz + cameraDist
          if (zDepth <= 40) continue

          const scale = fov / zDepth

          // Capture the exact 3D location of the anomaly focal point
          if (orbit.isAnomalous && Math.abs(angle - anomalyAngle) < 0.03) {
            anomalyScreenX = cx + rx * scale
            anomalyScreenY = cy + ry * scale
            anomalyScreenScale = scale
            anomalyScreenZ = zDepth
            hasAnomalyPoint = true
          }

          points.push({
            x: cx + rx * scale,
            y: cy + ry * scale,
            z: zDepth,
            size: (isParticleAnomalous ? 1.4 : 0.8) * scale,
            alpha: isParticleAnomalous ? 0.95 : 0.22 * scale,
            isRed: isParticleAnomalous,
            halo: isParticleAnomalous,
          })
        }

        // Project beacons travelling along the orbit
        for (let b = 0; b < orbit.beacons.length; b++) {
          const beacon = orbit.beacons[b]
          const currentAngle = effectiveElapsed * beacon.speed * 60 + beacon.offset
          let bx = orbit.radiusX * Math.cos(currentAngle)
          let by = orbit.radiusY * Math.sin(currentAngle)
          let bz = 0

          let beaconDisturbed = false

          if (orbit.isAnomalous && anomalyIntensity > 0) {
            const beaconDist = Math.abs(Math.sin((currentAngle - anomalyAngle) * 0.5))
            if (beaconDist < 0.25) {
              const defl = (1 - beaconDist / 0.25) * anomalyIntensity * 18
              bx += Math.cos(currentAngle) * defl
              by += Math.sin(currentAngle) * defl
              beaconDisturbed = true
            }
          }

          const [rx, ry, rz] = rotate3D(bx, by, bz, orbitRotX, orbitRotY, orbitRotZ)
          const zDepth = rz + cameraDist
          if (zDepth <= 40) continue

          const scale = fov / zDepth

          points.push({
            x: cx + rx * scale,
            y: cy + ry * scale,
            z: zDepth,
            size: beacon.size * scale * (beaconDisturbed ? 1.5 : 1.25),
            alpha: 1.0,
            isRed: beaconDisturbed,
            halo: true,
          })
        }
      }

      // 5. Painter's Sort (True 3D depth)
      points.sort((a, b) => b.z - a.z)

      // Use screen blending for ethereal glow
      ctx.globalCompositeOperation = 'screen'

      for (let i = 0; i < points.length; i++) {
        const pt = points[i]
        if (pt.x < -30 || pt.x > width + 30 || pt.y < -30 || pt.y > height + 30) continue

        // Draw particle dot: Red #EF4444 if anomalous, otherwise pure white #F5F5F5
        if (pt.isRed) {
          ctx.fillStyle = `rgba(239, 68, 68, ${pt.alpha})`
        } else {
          ctx.fillStyle = `rgba(245, 245, 245, ${pt.alpha})`
        }

        ctx.beginPath()
        ctx.arc(pt.x, pt.y, Math.max(0.45, pt.size), 0, Math.PI * 2)
        ctx.fill()

        // Soft halo on beacons and anomaly points
        if (pt.halo && pt.alpha > 0.5) {
          if (pt.isRed) {
            ctx.fillStyle = `rgba(239, 68, 68, ${pt.alpha * 0.35})`
          } else {
            ctx.fillStyle = `rgba(245, 245, 245, ${pt.alpha * 0.25})`
          }
          ctx.beginPath()
          ctx.arc(pt.x, pt.y, pt.size * 2.8, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      // 6. Draw Localized Restrained Red Pulse at Anomaly Focal Point
      if (hasAnomalyPoint && anomalyIntensity > 0.05) {
        // Concentric expanding alert rings at the anomaly site
        const pulseRadius1 = (12 + (anomalyProgress * 36) % 36) * anomalyScreenScale
        const pulseRadius2 = (8 + (anomalyProgress * 24) % 24) * anomalyScreenScale
        const pulseAlpha = Math.max(0, (1 - (anomalyProgress % 1.0)) * anomalyIntensity * 0.45)

        ctx.strokeStyle = `rgba(239, 68, 68, ${pulseAlpha})`
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.arc(anomalyScreenX, anomalyScreenY, pulseRadius1, 0, Math.PI * 2)
        ctx.stroke()

        ctx.strokeStyle = `rgba(239, 68, 68, ${pulseAlpha * 0.7})`
        ctx.lineWidth = 1.0
        ctx.beginPath()
        ctx.arc(anomalyScreenX, anomalyScreenY, pulseRadius2, 0, Math.PI * 2)
        ctx.stroke()

        // Small central reticle crosshairs at anomaly focus
        const crossSize = 4 * anomalyScreenScale
        ctx.strokeStyle = `rgba(239, 68, 68, ${anomalyIntensity * 0.8})`
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(anomalyScreenX - crossSize, anomalyScreenY)
        ctx.lineTo(anomalyScreenX + crossSize, anomalyScreenY)
        ctx.moveTo(anomalyScreenX, anomalyScreenY - crossSize)
        ctx.lineTo(anomalyScreenX, anomalyScreenY + crossSize)
        ctx.stroke()
      }

      // Reset composite operation
      ctx.globalCompositeOperation = 'source-over'

      animationFrameId = requestAnimationFrame(render)
    }

    animationFrameId = requestAnimationFrame(render)

    return () => {
      cancelAnimationFrame(animationFrameId)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('resize', initScene)
      observer.disconnect()
    }
  }, [])

  return (
    <div className="relative w-full h-full min-h-[480px] lg:min-h-[560px] xl:min-h-[600px] flex items-center justify-center pointer-events-auto select-none">
      <canvas ref={canvasRef} className="w-full h-full block" aria-hidden="true" />
    </div>
  )
}
