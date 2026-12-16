import { Check, ChevronDown, ChevronRight, Copy, Search, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { shortId } from '../../utils/format'

export function useCopy(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false)
  return [copied, (text: string) => {
    void navigator.clipboard?.writeText(text)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }]
}

export function CopyButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const [copied, copy] = useCopy()
  return (
    <button
      type="button"
      className={cn('inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] font-medium text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg [&_svg]:size-3.5', className)}
      onClick={event => {
        event.stopPropagation()
        copy(text)
      }}
      aria-label={label ?? 'Copy'}
    >
      {copied ? <Check className="text-success" /> : <Copy />}
      {label && <span>{copied ? 'Copied' : label}</span>}
    </button>
  )
}

/** Monospace id with copy interaction, shortened unless `full`. */
export function CopyableId({ value, full = false, className }: { value: string | null | undefined; full?: boolean; className?: string }) {
  const [copied, copy] = useCopy()
  const text = value ?? ''
  if (!text)
    return <span className="text-fg-subtle">-</span>
  return (
    <button
      type="button"
      title={copied ? 'Copied' : `Copy ${text}`}
      className={cn('group -mx-1 inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded px-1.5 py-0.5 font-mono text-[12.5px] text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg', className)}
      onClick={event => {
        event.stopPropagation()
        copy(text)
      }}
    >
      <span className="truncate">{full ? text : shortId(text)}</span>
      {copied ? <Check className="size-3.5 shrink-0 text-success" /> : <Copy className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />}
    </button>
  )
}

function highlightCodeLine(line: string, language?: string): ReactNode {
  const lang = (language ?? '').toLowerCase()
  if (lang === 'json')
    return highlightJson(line)
  if (!lang || lang === 'text' || lang === 'plain')
    return line

  const trimmed = line.trimStart()
  if ((lang === 'python' || lang === 'bash' || lang === 'shell' || lang === 'sh' || lang === 'yaml') && trimmed.startsWith('#'))
    return <span className="code-comment">{line}</span>
  if ((lang === 'typescript' || lang === 'ts' || lang === 'js' || lang === 'javascript') && trimmed.startsWith('//'))
    return <span className="code-comment">{line}</span>

  const tokenRe = /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|#.*$|\/\/.*$|\b(?:from|import|as|def|class|return|async|await|with|if|elif|else|for|in|try|except|finally|raise|true|false|null|True|False|None|const|let|var|function|export|interface|type|new|throw|catch)\b|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_][a-zA-Z0-9_]*(?=\())/g
  const parts: ReactNode[] = []
  let last = 0
  for (const match of line.matchAll(tokenRe)) {
    const index = match.index ?? 0
    if (index > last)
      parts.push(line.slice(last, index))
    const token = match[0]
    let cls = ''
    if (token.startsWith('#') || token.startsWith('//'))
      cls = 'code-comment'
    else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`'))
      cls = 'code-string'
    else if (/^\d/.test(token))
      cls = 'code-number'
    else if (/^(from|import|as|def|class|return|async|await|with|if|elif|else|for|in|try|except|finally|raise|true|false|null|True|False|None|const|let|var|function|export|interface|type|new|throw|catch)$/.test(token))
      cls = 'code-keyword'
    else
      cls = 'code-fn'
    parts.push(<span key={index} className={cls}>{token}</span>)
    last = index + token.length
  }
  if (last < line.length)
    parts.push(line.slice(last))
  return parts
}

function CodeLines({ code, language, maxHeight }: { code: string; language?: string; maxHeight?: string }) {
  const lines = useMemo(() => code.split('\n'), [code])
  return (
    <pre className={cn('overflow-auto py-3.5 font-mono text-[12.5px] leading-[1.6] text-fg', maxHeight)}>
      <code className="block min-w-full">
        {lines.map((line, index) => (
          <div key={index} className="flex px-3.5 hover:bg-surface-3/35">
            <span className="mr-4 inline-block w-7 shrink-0 select-none text-right text-[11px] text-fg-subtle/70 tabular">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 whitespace-pre">{highlightCodeLine(line, language)}</span>
          </div>
        ))}
      </code>
    </pre>
  )
}

export function CodeBlock({ code, language, className, maxHeight = 'max-h-[420px]' }: { code: string; language?: string; className?: string; maxHeight?: string }) {
  return (
    <div className={cn('group relative overflow-hidden rounded-xl border border-line bg-surface-2/80', className)}>
      <div className="flex h-9 items-center justify-between border-b border-line bg-surface/80 px-3.5">
        <span className="font-mono text-[11.5px] tracking-wide uppercase text-fg-subtle">{language ?? 'text'}</span>
        <CopyButton text={code} label="Copy" />
      </div>
      <CodeLines code={code} language={language} maxHeight={maxHeight} />
    </div>
  )
}

/** Code samples for multiple languages behind tabs. */
export function CodeTabs({ samples }: { samples: Array<{ label: string; language: string; code: string }> }) {
  const [active, setActive] = useState(0)
  const sample = samples[active] ?? samples[0]
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface-2/80">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface/80 pr-2.5">
        <div className="flex min-w-0 overflow-x-auto">
          {samples.map((item, index) => (
            <button
              key={item.label}
              type="button"
              className={cn('-mb-px h-10 shrink-0 cursor-pointer border-b-2 px-3.5 text-[13px] font-medium transition-colors', index === active ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg')}
              onClick={() => setActive(index)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <CopyButton text={sample.code} label="Copy" />
      </div>
      <CodeLines code={sample.code} language={sample.language} maxHeight="max-h-[420px]" />
    </div>
  )
}

const TOKEN = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g

function highlightJson(text: string): ReactNode[] {
  const parts: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0
    if (index > last)
      parts.push(text.slice(last, index))
    const token = match[0]
    const kind = token.startsWith('"') ? (match[2] ? 'json-key' : 'json-string') : /true|false|null/.test(token) ? 'json-literal' : 'json-number'
    parts.push(<span key={index} className={kind}>{token}</span>)
    last = index + token.length
  }
  if (last < text.length)
    parts.push(text.slice(last))
  return parts
}

function matchesSearch(keyName: string, value: unknown, needle: string): boolean {
  if (!needle)
    return true
  if (keyName.toLowerCase().includes(needle))
    return true
  if (value === null || value === undefined || typeof value !== 'object')
    return String(value).toLowerCase().includes(needle)
  if (Array.isArray(value))
    return value.some((item, idx) => matchesSearch(`[${idx}]`, item, needle))
  return Object.entries(value as Record<string, unknown>).some(([k, v]) => matchesSearch(k, v, needle))
}

function JsonTreeNode({
  name,
  value,
  path,
  depth,
  needle,
  expandAll,
}: {
  name?: string
  value: unknown
  path: string
  depth: number
  needle: string
  expandAll: boolean | null
}) {
  const isContainer = value !== null && typeof value === 'object'
  const entries = useMemo(() => {
    if (!isContainer)
      return []
    return Array.isArray(value)
      ? value.map((item, idx) => [`[${idx}]`, item, `${path}[${idx}]`] as const)
      : Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, v, path ? `${path}.${k}` : k] as const)
  }, [isContainer, value, path])

  const [open, setOpen] = useState(depth < 2)
  const effectiveOpen = expandAll !== null ? expandAll : needle ? true : open
  const [, copyPath] = useCopy()

  if (needle && !matchesSearch(name ?? '', value, needle))
    return null

  const copyThisPath = (event: React.MouseEvent) => {
    event.stopPropagation()
    copyPath(path || '$')
  }

  if (!isContainer) {
    const rendered = typeof value === 'string'
      ? <span className="json-string">"{value}"</span>
      : typeof value === 'number'
        ? <span className="json-number">{String(value)}</span>
        : <span className="json-literal">{String(value)}</span>
    return (
      <div className="group flex items-start gap-1.5 rounded px-1.5 py-0.5 font-mono text-[12.5px] leading-5 hover:bg-surface-3/45">
        <span className="w-3.5 shrink-0" />
        {name !== undefined && (
          <button
            type="button"
            onClick={copyThisPath}
            title={`Copy path ${path}`}
            className="json-key shrink-0 cursor-pointer text-left hover:underline"
          >
            {name}:
          </button>
        )}
        <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{rendered}</span>
      </div>
    )
  }

  const label = Array.isArray(value) ? `Array(${entries.length})` : `{${entries.length}}`
  return (
    <div className="font-mono text-[12.5px] leading-5">
      <div className="group flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-3/45">
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          className="inline-flex size-3.5 shrink-0 cursor-pointer items-center justify-center text-fg-subtle hover:text-fg"
          aria-label={effectiveOpen ? 'Collapse node' : 'Expand node'}
        >
          {effectiveOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        </button>
        {name !== undefined && (
          <button
            type="button"
            onClick={copyThisPath}
            title={`Copy path ${path}`}
            className="json-key cursor-pointer hover:underline"
          >
            {name}:
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          className="cursor-pointer text-[11.5px] text-fg-subtle hover:text-fg"
        >
          {label}
        </button>
      </div>
      {effectiveOpen && (
        <div className="ml-3 border-l border-line pl-2">
          {entries.length === 0 ? (
            <div className="px-2 py-0.5 text-[11.5px] text-fg-subtle">empty</div>
          ) : (
            entries.map(([k, v, childPath]) => (
              <JsonTreeNode
                key={childPath}
                name={k}
                value={v}
                path={childPath}
                depth={depth + 1}
                needle={needle}
                expandAll={expandAll}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

export function JsonViewer({ value, className, maxHeight = 'max-h-[520px]', label = 'JSON' }: { value: unknown; className?: string; maxHeight?: string; label?: string }) {
  const isComplex = value !== null && typeof value === 'object'
  const [mode, setMode] = useState<'tree' | 'raw'>(isComplex ? 'tree' : 'raw')
  const [search, setSearch] = useState('')
  const [expandAll, setExpandAll] = useState<boolean | null>(null)
  const needle = search.trim().toLowerCase()

  const text = useMemo(() => {
    try {
      return JSON.stringify(value, null, 2) ?? String(value)
    }
    catch {
      return String(value)
    }
  }, [value])
  const nodes = useMemo(() => text.length > 200_000 ? [text] : highlightJson(text), [text])

  return (
    <div className={cn('overflow-hidden rounded-xl border border-line bg-surface-2/80', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface/80 px-3 py-1.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11.5px] font-medium tracking-wide text-fg-subtle uppercase">{label}</span>
          {isComplex && (
            <div className="inline-flex rounded-md border border-line bg-surface-2 p-0.5 text-[11px]">
              <button
                type="button"
                className={cn('cursor-pointer rounded px-2 py-0.5 font-medium transition-colors', mode === 'tree' ? 'bg-surface text-fg shadow-card' : 'text-fg-muted hover:text-fg')}
                onClick={() => setMode('tree')}
              >
                Tree
              </button>
              <button
                type="button"
                className={cn('cursor-pointer rounded px-2 py-0.5 font-medium transition-colors', mode === 'raw' ? 'bg-surface text-fg shadow-card' : 'text-fg-muted hover:text-fg')}
                onClick={() => setMode('raw')}
              >
                Raw
              </button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {isComplex && mode === 'tree' && (
            <>
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2 size-3 text-fg-subtle" />
                <input
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                  placeholder="Filter keys..."
                  aria-label="Filter JSON keys or values"
                  className="h-6.5 w-32 rounded-md border border-line bg-surface pl-6 pr-5 text-[11.5px] text-fg outline-none placeholder:text-fg-subtle focus:w-44 focus:border-line-strong transition-all"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear JSON filter"
                    onClick={() => setSearch('')}
                    className="absolute right-1.5 cursor-pointer text-fg-subtle hover:text-fg"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium text-fg-muted hover:bg-surface-3 hover:text-fg"
                onClick={() => setExpandAll(prev => (prev === true ? false : true))}
              >
                {expandAll ? 'Collapse' : 'Expand'}
              </button>
            </>
          )}
          <CopyButton text={text} label="Copy" />
        </div>
      </div>
      {isComplex && mode === 'tree' ? (
        <div className={cn('overflow-auto p-3', maxHeight)}>
          <JsonTreeNode value={value} path="" depth={0} needle={needle} expandAll={expandAll} />
        </div>
      ) : (
        <pre className={cn('overflow-auto p-4 font-mono text-[12.5px] leading-[1.6] whitespace-pre-wrap break-words text-fg', maxHeight)}>{nodes}</pre>
      )}
    </div>
  )
}
