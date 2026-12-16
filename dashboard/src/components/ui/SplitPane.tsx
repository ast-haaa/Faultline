import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * Resizable desktop horizontal split pane with keyboard and double-click reset support.
 * Stacks vertically on viewports narrow enough to avoid horizontal overflow.
 */
export function SplitPane({
  left,
  right,
  defaultRatio = 46,
  minRatio = 26,
  maxRatio = 74,
  className,
  leftClassName,
  rightClassName,
  storageKey,
}: {
  left: ReactNode
  right: ReactNode
  defaultRatio?: number
  minRatio?: number
  maxRatio?: number
  className?: string
  leftClassName?: string
  rightClassName?: string
  storageKey?: string
}) {
  const [ratio, setRatio] = useState<number>(() => {
    if (!storageKey || typeof window === 'undefined')
      return defaultRatio
    try {
      const saved = Number(window.localStorage.getItem(storageKey))
      return Number.isFinite(saved) && saved >= minRatio && saved <= maxRatio ? saved : defaultRatio
    }
    catch {
      return defaultRatio
    }
  })
  const [dragging, setDragging] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const clamp = useCallback((next: number) => Math.max(minRatio, Math.min(maxRatio, Math.round(next * 10) / 10)), [minRatio, maxRatio])

  useEffect(() => {
    if (!storageKey || typeof window === 'undefined')
      return
    try {
      window.localStorage.setItem(storageKey, String(ratio))
    }
    catch {
      // Ignore storage quota / private mode failures
    }
  }, [ratio, storageKey])

  useEffect(() => {
    if (!dragging)
      return
    const onMove = (event: PointerEvent) => {
      const rect = containerRef.current?.getBoundingClientRect()
      if (!rect || rect.width <= 0)
        return
      const next = ((event.clientX - rect.left) / rect.width) * 100
      setRatio(clamp(next))
    }
    const onUp = () => setDragging(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [dragging, clamp])

  return (
    <div
      ref={containerRef}
      className={cn(
        'flex min-w-0 flex-col gap-3 lg:flex-row lg:gap-0',
        dragging && 'select-none cursor-col-resize',
        className,
      )}
    >
      <div
        className={cn('min-w-0 lg:shrink-0', leftClassName)}
        style={{ flexBasis: `${ratio}%` }}
      >
        {left}
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panels"
        aria-valuenow={Math.round(ratio)}
        aria-valuemin={minRatio}
        aria-valuemax={maxRatio}
        tabIndex={0}
        title="Drag to resize or double-click to reset"
        className={cn(
          'hidden lg:flex w-3 shrink-0 cursor-col-resize items-center justify-center group outline-none',
        )}
        onPointerDown={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDoubleClick={() => setRatio(defaultRatio)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault()
            setRatio(current => clamp(current - 2))
          }
          else if (event.key === 'ArrowRight') {
            event.preventDefault()
            setRatio(current => clamp(current + 2))
          }
          else if (event.key === 'Home') {
            event.preventDefault()
            setRatio(defaultRatio)
          }
        }}
      >
        <span
          className={cn(
            'h-12 w-[3px] rounded-full transition-colors duration-150',
            dragging
              ? 'bg-accent'
              : 'bg-border-strong/50 group-hover:bg-fg-muted group-focus-visible:bg-accent',
          )}
        />
      </div>

      <div className={cn('min-w-0 flex-1', rightClassName)}>
        {right}
      </div>
    </div>
  )
}
