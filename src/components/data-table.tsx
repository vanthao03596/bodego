import type { Key, ReactNode } from 'react'

import type { SortDirection } from '../lib/api/types'
import { ariaSort, nextSort } from '../lib/sorting'
import { cn } from '../lib/utils'
import { Card } from './ui'

export interface Column<TRow, TSortKey extends string = never> {
  id: string
  header: ReactNode
  cell: (row: TRow) => ReactNode
  /** Makes the header a link that sorts by this key. */
  sortKey?: TSortKey
  /** Direction of the first click on this header: 'asc' by default, 'desc' suits dates and amounts. */
  sortFirst?: SortDirection
  align?: 'left' | 'right'
  className?: string
}

export interface SortState<TSortKey extends string> {
  sort: TSortKey
  dir: SortDirection
}

/** Props to spread onto the caller's `<SortLink>`. */
export interface SortLinkProps {
  direction: SortDirection | false
  resetScroll: false
  children: ReactNode
}

interface DataTableProps<TRow, TSortKey extends string> {
  columns: ReadonlyArray<Column<TRow, TSortKey>>
  rows: ReadonlyArray<TRow>
  rowKey: (row: TRow) => Key
  /** The current sort, read from the URL. */
  sort?: SortState<TSortKey>
  /**
   * Renders a sortable header as a link to the `next` sort. The page writes the
   * link with its own route's `from` and `search`, so the search params stay
   * type-checked there; this component only decides what the next sort is.
   */
  renderSortLink?: (next: SortState<TSortKey>, props: SortLinkProps) => ReactNode
  caption?: string
  className?: string
}

export function DataTable<TRow, TSortKey extends string = never>({
  columns,
  rows,
  rowKey,
  sort,
  renderSortLink,
  caption,
  className,
}: DataTableProps<TRow, TSortKey>) {
  return (
    <Card className={cn('relative overflow-x-auto', className)}>
      <table className="w-full min-w-[40rem] text-left text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="border-b border-gray-200 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
          <tr>
            {columns.map((column) => {
              const { sortKey } = column
              const direction =
                sort && sortKey !== undefined && sort.sort === sortKey ? sort.dir : false
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={ariaSort(direction)}
                  className={cn(
                    'px-4 py-2.5 font-medium',
                    column.align === 'right' && 'text-right',
                  )}
                >
                  {sort && sortKey !== undefined && renderSortLink
                    ? renderSortLink(nextSort(sort, sortKey, column.sortFirst ?? 'asc'), {
                        direction,
                        resetScroll: false,
                        children: column.header,
                      })
                    : column.header}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
              {columns.map((column) => (
                <td
                  key={column.id}
                  className={cn(
                    'px-4 py-2.5',
                    column.align === 'right' && 'text-right tabular-nums',
                    column.className,
                  )}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}
