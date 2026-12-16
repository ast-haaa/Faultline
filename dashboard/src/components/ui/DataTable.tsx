import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { EmptyState } from './Card'

export interface Column<T> {
  label: ReactNode
  render: (row: T) => ReactNode
  sortValue?: (row: T) => string | number
  align?: 'left' | 'right' | 'center'
  className?: string
  /** CSS width, e.g. '120px' or '30%'. */
  width?: string
}

interface ColumnMeta {
  align?: 'left' | 'right' | 'center'
  className?: string
  width?: string
}

/**
 * Clean, sortable developer data table with comfortable row breathing room and accessible selection.
 */
export function DataTable<T>({
  rows,
  columns,
  onRow,
  selectedRow,
  rowKey,
  empty,
  className,
  maxHeight,
  minWidth = 640,
  initialSort,
  rowClassName,
}: {
  rows: T[]
  columns: Array<Column<T>>
  onRow?: (row: T) => void
  selectedRow?: (row: T) => boolean
  rowKey?: (row: T, index: number) => string
  empty?: ReactNode
  className?: string
  maxHeight?: string
  minWidth?: number
  initialSort?: { column: number; desc?: boolean }
  rowClassName?: (row: T) => string
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSort ? [{ id: `c${initialSort.column}`, desc: initialSort.desc ?? true }] : [])
  const tableColumns = useMemo<Array<ColumnDef<T>>>(() => columns.map((column, index) => ({
    id: `c${index}`,
    header: () => column.label,
    enableSorting: Boolean(column.sortValue),
    meta: { align: column.align, className: column.className, width: column.width } satisfies ColumnMeta,
    accessorFn: row => column.sortValue?.(row) ?? '',
    sortingFn: (left, right, id) => {
      const a = left.getValue(id) as string | number
      const b = right.getValue(id) as string | number
      if (typeof a === 'number' && typeof b === 'number')
        return a - b
      return String(a).localeCompare(String(b))
    },
    cell: info => column.render(info.row.original),
  })), [columns])
  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: rowKey ? (row, index) => rowKey(row, index) : undefined,
  })
  if (rows.length === 0)
    return <>{empty ?? <EmptyState title="No records" detail="Nothing matches the current filters." />}</>
  return (
    <div className={cn('min-w-0 overflow-auto', maxHeight, className)}>
      <table className="w-full border-collapse text-left text-[14px]" style={{ minWidth }}>
        <thead className="sticky top-0 z-10 bg-surface">
          {table.getHeaderGroups().map(group => (
            <tr key={group.id}>
              {group.headers.map(header => {
                const meta = header.column.columnDef.meta as ColumnMeta | undefined
                const sorted = header.column.getIsSorted()
                const canSort = header.column.getCanSort()
                return (
                  <th
                    key={header.id}
                    style={{ width: meta?.width }}
                    className={cn('h-11 border-b border-line bg-surface-2/40 px-4 text-[12px] font-medium tracking-[0.04em] uppercase whitespace-nowrap text-fg-subtle first:pl-5 last:pr-5', meta?.align === 'right' && 'text-right', meta?.align === 'center' && 'text-center')}
                  >
                    {canSort
                      ? (
                          <button type="button" className={cn('inline-flex cursor-pointer items-center gap-1.5 uppercase hover:text-fg', sorted && 'text-fg')} onClick={header.column.getToggleSortingHandler()}>
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {sorted === 'asc' ? <ArrowUp className="size-3.5" /> : sorted === 'desc' ? <ArrowDown className="size-3.5" /> : <ChevronsUpDown className="size-3.5 opacity-45" />}
                          </button>
                        )
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                )
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map(row => {
            const selected = selectedRow?.(row.original) ?? false
            return (
              <tr
                key={row.id}
                aria-selected={selected || undefined}
                tabIndex={onRow ? 0 : undefined}
                className={cn(
                  'group border-b border-line/70 last:border-b-0 transition-colors duration-100',
                  onRow && 'cursor-pointer hover:bg-surface-2/65 focus-visible:bg-surface-2 focus-visible:outline-none',
                  selected && 'bg-surface-2 shadow-[inset_2px_0_0_var(--accent)] hover:bg-surface-2',
                  rowClassName?.(row.original),
                )}
                onClick={() => onRow?.(row.original)}
                onKeyDown={event => {
                  if (onRow && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault()
                    onRow(row.original)
                  }
                }}
              >
                {row.getVisibleCells().map(cell => {
                  const meta = cell.column.columnDef.meta as ColumnMeta | undefined
                  return (
                    <td key={cell.id} className={cn('min-h-13 px-4 py-3 align-middle text-fg first:pl-5 last:pr-5', meta?.align === 'right' && 'tabular text-right', meta?.align === 'center' && 'text-center', meta?.className)}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
