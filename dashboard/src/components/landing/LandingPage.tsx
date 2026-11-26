import { LandingNavbar } from './LandingNavbar'
import { HeroSection } from './HeroSection'
import { DynamicTerminalDemo } from './DynamicTerminalDemo'
import { WorkflowSection } from './WorkflowSection'
import { LandingFooter } from './LandingFooter'
import Galaxy from './Galaxy'

interface LandingPageProps {
  onLaunchDashboard: () => void
}

export function LandingPage({ onLaunchDashboard }: LandingPageProps) {
  return (
    <div className="relative min-h-screen bg-[#000000] text-white font-sans selection:bg-neutral-800 selection:text-white antialiased overflow-x-hidden">
      {/* Full-Page Fixed Background Galaxy */}
      <div className="fixed inset-0 z-0 pointer-events-auto overflow-hidden">
        <Galaxy
          density={0.35}
          glowIntensity={0.03}
          flareIntensity={0}
          starSpeed={0.18}
          mouseRepulsion
          clickWarp
          starColors={['#ffffff', '#d4d4d8', '#71717a']}
          hueShift={0}
          saturation={0}
          starSize={0.45}
          twinkleIntensity={0}
          speed={0.3}
          rotationSpeed={0.015}
          layers={4}
          direction="forward"
          repulsionStrength={1.5}
          mouseInteraction
          intro
          lightMode={false}
        />
      </div>

      {/* Minimal Sticky Navigation */}
      <LandingNavbar onLaunchDashboard={onLaunchDashboard} />

      {/* Main Content: 3 Cohesive Sections with Transparent Backgrounds */}
      <main className="relative z-10 pointer-events-none">
        {/* Section 1: Hero with Orbital Anomaly 3D Visualization */}
        <HeroSection onLaunchDashboard={onLaunchDashboard} />

        {/* Section 2: Interactive CLI Demonstration */}
        <DynamicTerminalDemo />

        {/* Section 3: Animated Execution Diagram (Trace → Diagnose → Replay) */}
        <WorkflowSection />
      </main>

      {/* Minimal Footer */}
      <div className="relative z-10 pointer-events-none">
        <LandingFooter onLaunchDashboard={onLaunchDashboard} />
      </div>
    </div>
  )
}
