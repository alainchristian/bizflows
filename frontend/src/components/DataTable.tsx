import { Button, Table, TextField } from '@radix-ui/themes'
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table'
import { useState, type ReactNode } from 'react'
import { IconSearch } from './Icons.tsx'

export interface DataTableProps<T> {
  columns: ColumnDef<T, unknown>[]
  data: T[]
  searchPlaceholder?: string
  pageSize?: number
  onRowClick?: (row: T) => void
  emptyMessage?: string
  toolbarExtra?: ReactNode
}

export function DataTable<T>({
  columns,
  data,
  searchPlaceholder = 'Search...',
  pageSize = 10,
  onRowClick,
  emptyMessage = 'No results.',
  toolbarExtra,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([])
  const [globalFilter, setGlobalFilter] = useState('')

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  })

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--bf-border)] bg-[var(--bf-surface)] shadow-[var(--bf-shadow-xs)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--bf-border)] px-4 py-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="w-full max-w-xs">
            <TextField.Root
              placeholder={searchPlaceholder}
              value={globalFilter}
              onChange={(e) => setGlobalFilter(e.target.value)}
            >
              <TextField.Slot>
                <IconSearch className="h-3.5 w-3.5 text-[var(--bf-text-muted)]" />
              </TextField.Slot>
            </TextField.Root>
          </div>
          {toolbarExtra}
        </div>
        <span className="font-numeric text-xs text-[var(--bf-text-muted)]">
          {table.getFilteredRowModel().rows.length}{' '}
          {table.getFilteredRowModel().rows.length === 1 ? 'record' : 'records'}
        </span>
      </div>

      <div className="overflow-x-auto">
        <Table.Root>
          <Table.Header>
            {table.getHeaderGroups().map((headerGroup) => (
              <Table.Row key={headerGroup.id} className="bg-[var(--bf-bg)]/80">
                {headerGroup.headers.map((header) => (
                  <Table.ColumnHeaderCell
                    key={header.id}
                    className="text-[11px] font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]"
                  >
                    {header.isPlaceholder ? null : (
                      <button
                        type="button"
                        className="flex items-center gap-1 font-semibold text-[var(--bf-text-secondary)] transition-colors hover:text-[var(--bf-text)]"
                        onClick={header.column.getToggleSortingHandler()}
                        disabled={!header.column.getCanSort()}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {{ asc: ' ▲', desc: ' ▼' }[header.column.getIsSorted() as string] ?? ''}
                      </button>
                    )}
                  </Table.ColumnHeaderCell>
                ))}
              </Table.Row>
            ))}
          </Table.Header>
          <Table.Body>
            {table.getRowModel().rows.length === 0 && (
              <Table.Row>
                <Table.Cell
                  colSpan={columns.length}
                  className="py-12 text-center text-sm text-[var(--bf-text-muted)]"
                >
                  {emptyMessage}
                </Table.Cell>
              </Table.Row>
            )}
            {table.getRowModel().rows.map((row) => (
              <Table.Row
                key={row.id}
                className={
                  onRowClick
                    ? 'cursor-pointer transition-colors hover:bg-[var(--bf-surface-hover)]'
                    : 'transition-colors hover:bg-[var(--bf-surface-hover)]/60'
                }
                onClick={() => onRowClick?.(row.original)}
              >
                {row.getVisibleCells().map((cell) => (
                  <Table.Cell key={cell.id} className="text-sm text-[var(--bf-text)]">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      </div>

      {table.getPageCount() > 1 && (
        <div className="flex items-center justify-between border-t border-[var(--bf-border)] bg-[var(--bf-bg)]/50 px-4 py-2.5 text-xs text-[var(--bf-text-secondary)]">
          <span className="font-numeric">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="soft"
              color="gray"
              size="1"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              Previous
            </Button>
            <Button
              variant="soft"
              color="gray"
              size="1"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
