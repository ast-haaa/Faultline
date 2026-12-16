import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/utils'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle'
type Size = 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm'

const variants: Record<Variant, string> = {
  primary: 'border-transparent bg-accent text-accent-fg shadow-card hover:bg-accent-hover',
  secondary: 'border-line bg-surface text-fg shadow-card hover:bg-surface-2 hover:border-line-strong',
  ghost: 'border-transparent bg-transparent text-fg-muted hover:bg-surface-2 hover:text-fg',
  subtle: 'border-transparent bg-surface-2 text-fg hover:bg-surface-3',
  danger: 'border-line bg-surface text-danger-text shadow-card hover:bg-danger-soft hover:border-danger/40',
}

const sizes: Record<Size, string> = {
  xs: 'h-7 gap-1.5 rounded-md px-2.5 text-[12px]',
  sm: 'h-8.5 gap-1.5 rounded-lg px-3 text-[13px]',
  md: 'h-9.5 gap-2 rounded-lg px-4 text-[14px]',
  icon: 'size-9.5 rounded-lg',
  'icon-sm': 'size-8 rounded-lg',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  className,
  children,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: ReactNode }) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center border font-medium whitespace-nowrap transition-all duration-150 select-none active:scale-[0.985] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  )
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-surface-2 px-1.5 font-mono text-[11px] font-medium text-fg-muted', className)}>
      {children}
    </kbd>
  )
}
