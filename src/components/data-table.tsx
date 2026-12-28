import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Key, MouseEvent, ReactNode } from 'react'

import type { SortDirection } from '../lib/api/types'
import { ariaSort, nextSort } from '../lib/sorting'
import { useIsPhone } from '../lib/use-is-phone'
import { cn } from '../lib/utils'
import { Button } from './button'
import { EyeIcon } from './icons'
import { Card } from './ui'
import { t } from '../lib/text'

export interface Column<TRow, TSortKey extends string = never> {
  id: string
  header: ReactNode
  cell: (row: TRow) => ReactNode
  /** Makes the header a link that sorts by this key. */
  sortKey?: TSortKey
  /** Direction of the first click on this header: 'asc' by default, 'desc' suits dates and amounts. */
  sortFirst?: SortDirection
  align?: 'left' | 'right'
  /**
   * Where it goes on a phone, which gets a card for each row: 'title' (the first column's
   * default), 'aside' beside the title, 'plain' below it, or the default: below it, after its header.
   */
  phone?: 'title' | 'aside' | 'plain'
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

/** Rows to do something with at once. */
export interface Selection<TRow> {
  keys: ReadonlySet<Key>
  onChange: (keys: ReadonlySet<Key>) => void
  /** What a row is called, e.g. its number. */
  label: (row: TRow) => string
}

/** A quick look at a row beside the table, by the button in the row or with Space. Not on a phone. */
export interface Peek<TRow> {
  /** The row that is open. */
  open: Key | null
  onOpen: (row: TRow) => void
  /** What a row is called, e.g. its number. */
  label: (row: TRow) => string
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
  /** A row above the others that adds them up. */
  summary?: TRow
  caption?: string
  /** Adds a column of checkboxes. */
  selection?: Selection<TRow>
  peek?: Peek<TRow>
  className?: string
}

/**
 * A press anywhere in a row does what its `data-row-action` (a `RowLink`, or a button) does,
 * including opening a new tab with Ctrl, Cmd or the middle button.
 */
function pressRow(event: MouseEvent<HTMLElement>) {
  const row = event.currentTarget
  const target = event.target as Element
  // Dialogs opened from a row are its children in React, but not on the page.
  if (!row.contains(target)) return
  // The row's other controls do their own thing, and selecting text to copy isn't a press.
  if (target.closest('a, button, input, select, textarea, label, [data-select-cell]')) return
  if (window.getSelection()?.isCollapsed === false) return
  const middle = event.button === 1
  if (event.button !== 0 && !middle) return
  row.querySelector('[data-row-action]')?.dispatchEvent(
    new window.MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ctrlKey: event.ctrlKey || middle,
      metaKey: event.metaKey || middle,
      shiftKey: event.shiftKey,
    }),
  )
}

/** Space opens the row under the mouse, or the one whose link has the focus. */
function useSpaceToPeek(onSpace: ((index: number) => void) | undefined) {
  const body = useRef<HTMLTableSectionElement>(null)
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (!onSpace || event.key !== ' ' || event.defaultPrevented || event.repeat) return
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const rows = [...(body.current?.rows ?? [])]
    const target = event.target as Element
    const focused = rows.findIndex((row) => row.contains(target))
    // Elsewhere Space belongs to what has the focus: a button, a text box, an open dialog.
    const free = focused < 0 ? target.matches('body, main') : target.matches('a')
    const index = focused < 0 ? rows.findIndex((row) => row.matches(':hover')) : focused
    if (!free || index < 0) return
    event.preventDefault() // Space also scrolls the page.
    onSpace(index)
  })
  const enabled = onSpace !== undefined
  useEffect(() => {
    if (!enabled) return
    document.addEventListener('keydown', press)
    return () => document.removeEventListener('keydown', press)
  }, [enabled])
  return body
}

/**
 * Whether the table is wider than its card. The card scrolls only then: a box
 * that scrolls would keep the column headers from sticking to the page.
 */
function useScrollsSideways() {
  const [scrolls, setScrolls] = useState(false)
  const ref = useCallback((card: HTMLElement | null) => {
    const table = card?.querySelector('table')
    if (!card || !table) return
    const observer = new ResizeObserver(() => setScrolls(table.offsetWidth > card.clientWidth))
    observer.observe(card)
    observer.observe(table)
    return () => observer.disconnect()
  }, [])
  return { ref, scrolls }
}

export function DataTable<TRow, TSortKey extends string = never>({
  columns,
  rows,
  rowKey,
  sort,
  renderSortLink,
  summary,
  caption,
  selection,
  peek,
  className,
}: DataTableProps<TRow, TSortKey>) {
  const { ref, scrolls } = useScrollsSideways()
  const selectRow = useSelectRow(rows, rowKey, selection)
  const body = useSpaceToPeek(peek && ((index) => peek.onOpen(rows[index])))
  const open = peek?.open ?? null
  useEffect(() => {
    if (open === null) return
    body.current?.querySelector('[data-peeked]')?.scrollIntoView({ block: 'nearest' })
  }, [body, open])
  if (useIsPhone()) {
    return (
      <Cards
        columns={columns}
        summary={summary}
        rows={rows}
        rowKey={rowKey}
        caption={caption}
        selection={selection}
        className={className}
      />
    )
  }
  return (
    <Card
      ref={ref}
      className={cn('relative', scrolls ? 'overflow-x-auto' : 'overflow-clip', className)}
    >
      <table className="w-full min-w-[40rem] text-left text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead
          className={cn(
            'text-xs text-muted-foreground *:*:bg-surface *:*:shadow-[inset_0_-1px_var(--color-border)]',
            // In view while the page scrolls. A phone gets cards instead, so no header is above it.
            !scrolls && '*:*:sticky *:*:top-0 *:*:z-10',
          )}
        >
          <tr>
            {selection && (
              <th scope="col" className="w-10 py-2.5 pl-card">
                <SelectAll rows={rows} rowKey={rowKey} selection={selection} />
              </th>
            )}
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
                    'px-4 py-2.5 font-medium whitespace-nowrap first:pl-card last:pr-card',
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
        <tbody ref={body} className="divide-y divide-divider">
          {summary && (
            <tr className="bg-muted/50 font-semibold">
              {selection && <td aria-label={t('Tổng cộng')} />}
              {columns.map((column) => (
                <td
                  key={column.id}
                  className={cn(
                    'px-4 py-2.5 first:pl-card last:pr-card',
                    column.align === 'right' && 'text-right tabular-nums',
                    column.className,
                  )}
                >
                  {column.cell(summary)}
                </td>
              ))}
            </tr>
          )}
          {rows.map((row) => (
            // A shortcut for the mouse. The keyboard and screen readers use the link in the row.
            <tr
              key={rowKey(row)}
              data-peeked={open === rowKey(row) ? '' : undefined}
              onClick={pressRow}
              onAuxClick={pressRow}
              className={cn(
                'group/row scroll-mt-28 scroll-mb-4 hover:bg-muted/50 has-data-row-action:cursor-pointer',
                'data-peeked:bg-muted/50',
              )}
            >
              {selection && (
                <td data-select-cell className="w-10 cursor-default py-2.5 pl-card">
                  <SelectRow row={row} rowKey={rowKey} selection={selection} onSelect={selectRow} />
                </td>
              )}
              {columns.map((column, index) => (
                <td
                  key={column.id}
                  className={cn(
                    'px-4 py-2.5 first:pl-card last:pr-card',
                    column.align === 'right' && 'text-right tabular-nums',
                    column.className,
                  )}
                >
                  {peek && index === 0 ? (
                    <span className="relative inline-flex items-center">
                      {column.cell(row)}
                      <Button
                        variant="ghost"
                        size="sm"
                        title={t('Xem nhanh (phím cách)')}
                        aria-label={t('Xem nhanh {name}', { name: peek.label(row) })}
                        // Over the space between the columns, so that it takes none.
                        className="absolute left-full opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                        onClick={() => peek.onOpen(row)}
                      >
                        <EyeIcon />
                      </Button>
                    </span>
                  ) : (
                    column.cell(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

interface SelectProps<TRow> {
  rowKey: (row: TRow) => Key
  selection: Selection<TRow>
}

/**
 * Selects a row, or with Shift every row from the one pressed before it. Those then
 * all get what this one gets.
 */
function useSelectRow<TRow>(
  rows: ReadonlyArray<TRow>,
  rowKey: (row: TRow) => Key,
  selection: Selection<TRow> | undefined,
) {
  const last = useRef<Key | null>(null)
  return (row: TRow, checked: boolean, range: boolean) => {
    if (!selection) return
    const keys = rows.map(rowKey)
    const to = keys.indexOf(rowKey(row))
    const from = range && last.current !== null ? keys.indexOf(last.current) : -1
    const changed = from < 0 ? [keys[to]] : keys.slice(Math.min(from, to), Math.max(from, to) + 1)
    const next = new Set(selection.keys)
    for (const key of changed) {
      if (checked) next.add(key)
      else next.delete(key)
    }
    last.current = keys[to]
    selection.onChange(next)
  }
}

/** The rows on a phone. Sorting is a select above them (see `ListResults`). */
function Cards<TRow, TSortKey extends string>({
  columns,
  summary,
  rows,
  rowKey,
  caption,
  selection,
  className,
}: Omit<DataTableProps<TRow, TSortKey>, 'sort' | 'renderSortLink' | 'peek'>) {
  const selectRow = useSelectRow(rows, rowKey, selection)
  const place = (column: Column<TRow, TSortKey>, index: number) =>
    column.phone ?? (index === 0 ? 'title' : 'labelled')
  const cells = (row: TRow, wanted: string) =>
    columns
      .filter((column, index) => place(column, index) === wanted)
      .map((column) => ({ ...column, content: column.cell(row) }))
      .filter(({ content }) => content !== null && content !== undefined && content !== '')

  return (
    <Card className={className}>
      {selection && (
        <div className="flex items-center gap-3 border-b border-border px-card py-3 text-sm text-muted-foreground">
          <SelectAll rows={rows} rowKey={rowKey} selection={selection} />
          <span aria-hidden="true">{t('Chọn tất cả')}</span>
        </div>
      )}
      <ul aria-label={caption} className="divide-y divide-divider text-sm">
        {(summary ? [summary, ...rows] : rows).map((row) => (
          // A shortcut for touch, like the rows of the table.
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- the keyboard uses the link in the card
          <li
            key={rowKey(row)}
            onClick={pressRow}
            onAuxClick={pressRow}
            className={cn(
              'flex gap-3 px-card py-3 has-data-row-action:cursor-pointer has-data-row-action:active:bg-muted/50',
              row === summary && 'bg-muted/50 font-semibold',
            )}
          >
            {selection && row !== summary && (
              <span data-select-cell className="-my-3 -ml-card py-3 pl-card">
                <SelectRow row={row} rowKey={rowKey} selection={selection} onSelect={selectRow} />
              </span>
            )}
            <div className="grid min-w-0 flex-1 gap-1.5">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                {(['title', 'aside'] as const).map((wanted) => (
                  <div
                    key={wanted}
                    className={cn(
                      'break-words',
                      // Beside a long amount the title keeps a readable width: the amount goes below it.
                      wanted === 'title'
                        ? 'min-w-32 flex-1 basis-0'
                        : 'max-w-full font-medium tabular-nums',
                    )}
                  >
                    {cells(row, wanted).map(({ id, content }) => (
                      <div key={id}>{content}</div>
                    ))}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-muted-foreground empty:hidden">
                {cells(row, 'plain').map(({ id, content }) => (
                  <div key={id} className="min-w-0 break-words">
                    {content}
                  </div>
                ))}
                {cells(row, 'labelled').map(({ id, header, content }) => (
                  <div key={id} className="flex min-w-0 items-center gap-1 tabular-nums">
                    <span>{header}:</span>
                    <span className="min-w-0 text-foreground">{content}</span>
                  </div>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function SelectAll<TRow>({
  rows,
  rowKey,
  selection: { keys, onChange },
}: SelectProps<TRow> & { rows: ReadonlyArray<TRow> }) {
  const count = rows.filter((row) => keys.has(rowKey(row))).length
  const all = count === rows.length
  return (
    <Checkbox
      aria-label={t('Chọn tất cả trên trang này')}
      className="align-middle"
      checked={all ? true : count > 0 ? 'indeterminate' : false}
      onCheckedChange={() => {
        const next = new Set(keys)
        for (const key of rows.map(rowKey)) {
          if (all) next.delete(key)
          else next.add(key)
        }
        onChange(next)
      }}
    >
      <CheckboxIndicator />
    </Checkbox>
  )
}

function SelectRow<TRow>({
  row,
  rowKey,
  selection: { keys, label },
  onSelect,
}: SelectProps<TRow> & {
  row: TRow
  onSelect: (row: TRow, checked: boolean, range: boolean) => void
}) {
  const shift = useRef(false)
  return (
    <Checkbox
      aria-label={t('Chọn {name}', { name: label(row) })}
      className="align-middle"
      checked={keys.has(rowKey(row))}
      onMouseDown={(event) => {
        // Shift would also select the text in between.
        if (event.shiftKey) event.preventDefault()
      }}
      onClickCapture={(event) => {
        shift.current = event.shiftKey
      }}
      onCheckedChange={(checked) => onSelect(row, checked === true, shift.current)}
    >
      <CheckboxIndicator />
    </Checkbox>
  )
}
