import { ChevronDown, Search, X } from 'lucide-react'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const control = 'w-full min-w-0 rounded-lg border border-line bg-surface text-[14px] text-fg shadow-card transition-colors placeholder:text-fg-subtle hover:border-line-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-55'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input autoComplete="off" className={cn(control, 'h-9.5 px-3', className)} {...props} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(control, 'min-h-24 px-3 py-2.5 font-mono text-[13px] leading-6', className)} {...props} />
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={cn('relative inline-flex min-w-0', className)}>
      <select className={cn(control, 'h-9.5 cursor-pointer appearance-none pr-8 pl-3')} {...props}>{children}</select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-fg-subtle" />
    </span>
  )
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-[13px] font-medium text-fg-muted">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-fg-subtle">{hint}</span>}
    </label>
  )
}

export function TextField({ label, value, onChange, placeholder, type = 'text', hint, className }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; type?: string; hint?: ReactNode; className?: string }) {
  return (
    <Field label={label} hint={hint} className={className}>
      <Input type={type} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
    </Field>
  )
}

export function SelectField({ label, value, options, onChange, hint, className, groups }: { label: string; value: string; options: Array<[string, string]>; onChange: (value: string) => void; hint?: ReactNode; className?: string; groups?: Record<string, string> }) {
  return (
    <Field label={label} hint={hint} className={className}>
      <Select className="w-full" value={value} onChange={event => onChange(event.target.value)}>
        {groups
          ? groupOptions(options, groups).map(([name, items]) => (
              <optgroup key={name} label={name}>
                {items.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
              </optgroup>
            ))
          : options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </Select>
    </Field>
  )
}

/** Options in the order given, split wherever the group name changes. */
function groupOptions(options: Array<[string, string]>, groups: Record<string, string>): Array<[string, Array<[string, string]>]> {
  const sections: Array<[string, Array<[string, string]>]> = []
  for (const option of options) {
    const name = groups[option[0]] ?? ''
    const last = sections[sections.length - 1]
    if (last && last[0] === name)
      last[1].push(option)
    else
      sections.push([name, [option]])
  }
  return sections
}

export function SearchInput({ value, onChange, placeholder = 'Search', className, onSubmit }: { value: string; onChange: (value: string) => void; placeholder?: string; className?: string; onSubmit?: () => void }) {
  return (
    <span className={cn('relative inline-flex min-w-0 items-center', className)}>
      <Search className="pointer-events-none absolute left-3 size-4 text-fg-subtle" />
      <Input
        className="pr-8 pl-9"
        value={value}
        placeholder={placeholder}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter')
            onSubmit?.()
        }}
      />
      {value && (
        <button type="button" aria-label="Clear search" className="absolute right-2 grid size-6 place-items-center rounded text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg" onClick={() => onChange('')}>
          <X className="size-3.5" />
        </button>
      )}
    </span>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label?: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 text-[14px] text-fg-muted">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={cn('relative inline-flex h-5.5 w-10 shrink-0 cursor-pointer items-center rounded-full border border-line/60 transition-colors', checked ? 'bg-accent border-transparent' : 'bg-surface-3')}
        onClick={() => onChange(!checked)}
      >
        <span className={cn('inline-block size-4 rounded-full shadow-card transition-transform', checked ? 'translate-x-5 bg-accent-fg' : 'translate-x-0.5 bg-fg-muted')} />
      </button>
      {label && <span>{label}</span>}
    </label>
  )
}
