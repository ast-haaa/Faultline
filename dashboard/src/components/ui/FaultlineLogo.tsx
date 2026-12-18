interface FaultlineLogoProps {
  className?: string
  showWordmark?: boolean
  size?: number
  glow?: boolean
}

export function FaultlineLogo({
  className = '',
  showWordmark = true,
  size = 24,
  glow = false,
}: FaultlineLogoProps) {
  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      {/* Monochrome Fractured Faultline Symbol */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        {/* Left tectonic block */}
        <path
          d="M 5 6 L 16 6 L 12 17 L 18 17 L 11 26 L 5 26 Z"
          fill="#FFFFFF"
          fillOpacity="0.95"
        />
        {/* Right tectonic block, fractured and offset along fault line */}
        <path
          d="M 18 6 L 27 6 L 27 26 L 15 26 L 21 16 L 15 16 Z"
          fill="#FFFFFF"
          fillOpacity="0.4"
        />
        {/* Faultline rift incision */}
        <path
          d="M 16 4 L 12 16.5 L 18 16.5 L 11 28"
          stroke="#000000"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showWordmark && (
        <span className="font-sans text-[13.5px] font-semibold tracking-[0.06em] text-[#F5F5F5] uppercase">
          Faultline
        </span>
      )}
    </div>
  )
}
