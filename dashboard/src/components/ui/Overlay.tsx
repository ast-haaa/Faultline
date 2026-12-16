import { X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'
import { Button } from './Button'

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open)
      return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape')
        onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
}

function useRestoreFocus(open: boolean) {
  useEffect(() => {
    if (!open)
      return
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => {
      if (prev && document.contains(prev))
        prev.focus()
    }
  }, [open])
}

/**
 * Right-hand slide-over inspection/form drawer rendered in a portal.
 */
export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'max-w-xl',
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  width?: string
}) {
  useEscape(open, onClose)
  useRestoreFocus(open)
  if (!open)
    return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="Close panel" className="animate-fade-in fixed inset-0 bg-black/55 backdrop-blur-[1px]" onClick={onClose} />
      <aside role="dialog" aria-modal="true" className={cn('animate-slide-in relative flex h-full w-full flex-col border-l border-line bg-surface shadow-pop', width)}>
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div className="min-w-0">
            <h2 className="text-[19px] font-semibold tracking-tight text-fg">{title}</h2>
            {description && <p className="mt-1 text-[13.5px] leading-relaxed text-fg-muted">{description}</p>}
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}><X /></Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2.5 border-t border-line bg-surface-2/30 px-6 py-4">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  )
}

/**
 * Dropdown menu anchored cleanly in a portal so table/card overflow never clips it.
 */
export function Menu({
  trigger,
  items,
  align = 'right',
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode
  items: Array<{ label: ReactNode; icon?: ReactNode; onSelect: () => void; danger?: boolean; hint?: ReactNode }>
  align?: 'left' | 'right'
}) {
  const [position, setPosition] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const open = position !== null
  const close = useCallback(() => setPosition(null), [])
  useEscape(open, close)
  useEffect(() => {
    if (!open)
      return
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (!anchorRef.current?.contains(target) && !menuRef.current?.contains(target))
        close()
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [open, close])
  const toggle = () => {
    if (open) {
      close()
      return
    }
    const rect = anchorRef.current?.getBoundingClientRect()
    if (!rect)
      return
    const openUpward = rect.bottom + 240 > window.innerHeight && rect.top > window.innerHeight - rect.bottom
    const vertical = openUpward
      ? { bottom: Math.max(8, window.innerHeight - rect.top + 6) }
      : { top: rect.bottom + 6 }
    const horizontal = align === 'right'
      ? { right: Math.max(8, Math.min(window.innerWidth - 220, window.innerWidth - rect.right)) }
      : { left: Math.max(8, Math.min(window.innerWidth - 220, rect.left)) }
    setPosition({ ...vertical, ...horizontal })
  }
  return (
    <span ref={anchorRef} className="relative inline-flex">
      {trigger({ open, toggle })}
      {position && createPortal(
        <div ref={menuRef} role="menu" style={{ top: position.top, bottom: position.bottom, left: position.left, right: position.right }} className="animate-fade-in fixed z-[80] min-w-52 overflow-hidden rounded-xl border border-line bg-surface p-1.5 shadow-pop">
          {items.map((item, index) => (
            <button
              key={index}
              type="button"
              role="menuitem"
              className={cn('flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] transition-colors [&_svg]:size-4', item.danger ? 'text-danger-text hover:bg-danger-soft' : 'text-fg hover:bg-surface-2')}
              onClick={() => {
                close()
                item.onSelect()
              }}
            >
              {item.icon && <span className="text-fg-subtle">{item.icon}</span>}
              <span className="flex-1">{item.label}</span>
              {item.hint && <span className="text-[12px] text-fg-subtle">{item.hint}</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </span>
  )
}

/** Temporary confirmation toast shown in the bottom-right corner. */
export function Toast({ message, tone = 'neutral', onDone }: { message: string; tone?: 'neutral' | 'danger' | 'success'; onDone: () => void }) {
  useEffect(() => {
    if (!message)
      return
    const timer = window.setTimeout(onDone, 3600)
    return () => window.clearTimeout(timer)
  }, [message, onDone])
  if (!message)
    return null
  return createPortal(
    <div role="status" className={cn('animate-fade-in fixed right-5 bottom-5 z-[60] flex max-w-sm items-center gap-3 rounded-xl border px-4 py-2.5 text-[13.5px] font-medium shadow-pop', tone === 'danger' ? 'border-danger/35 bg-danger-soft text-danger-text' : tone === 'success' ? 'border-success/35 bg-surface text-fg' : 'border-line bg-surface text-fg')}>
      <span className="min-w-0 flex-1">{message}</span>
      <button type="button" aria-label="Dismiss notification" onClick={onDone} className="cursor-pointer rounded p-0.5 opacity-70 transition-opacity hover:opacity-100">
        <X className="size-3.5" />
      </button>
    </div>,
    document.body,
  )
}

/** Modal confirmation dialog for sensitive or destructive actions. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  confirmVariant = 'danger',
  onConfirm,
  onClose,
}: {
  open: boolean
  title: ReactNode
  description?: ReactNode
  confirmLabel?: string
  confirmVariant?: 'danger' | 'primary'
  onConfirm: () => void
  onClose: () => void
}) {
  useEscape(open, onClose)
  useRestoreFocus(open)
  if (!open)
    return null
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button type="button" aria-label="Close confirmation" className="animate-fade-in fixed inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" className="animate-scale-in relative w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-pop">
        <h3 className="text-[18px] font-semibold tracking-tight text-fg">{title}</h3>
        {description && <p className="mt-2 text-[14px] leading-relaxed text-fg-muted">{description}</p>}
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant={confirmVariant} size="sm" onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
