import { Button as UiButton } from '@ui-sdk/react/button'
import { createParts } from '@ui-sdk/react/primitive'
import { useId, useState } from 'react'
import type { ReactNode } from 'react'

import { formatCount } from '../../lib/format'
import { cn } from '../../lib/utils'
import { buttonLook } from '../styles'
import { toast } from '../toaster'
import { cellKey, sheet } from './sheet'
import type { Cells } from './sheet'

const parts = createParts(sheet, {
  table: 'table',
  cell: 'td',
  input: 'input',
  undo: 'button',
  redo: 'button',
})

const undoLook = { ...buttonLook({ size: 'sm' }), className: 'aria-disabled:opacity-50' }

export interface SheetColumn<TRow> {
  id: string
  header: string
  /** What a cell starts with. */
  text: (row: TRow) => string
  /** Checks what's in a cell, and makes the column one that can be changed. */
  error?: (text: string) => string | undefined
  format?: (text: string) => string
  /** Shown after the text, such as the difference with the old value. */
  note?: (text: string, row: TRow) => ReactNode
  align?: 'right'
  className?: string
}

interface SheetProps<TRow> {
  label: string
  columns: ReadonlyArray<SheetColumn<TRow>>
  /** Only read when the sheet appears. Give it a new `key` for other rows. */
  rows: ReadonlyArray<TRow>
  rowKey: (row: TRow) => string | number
  rowLabel: (row: TRow) => string
  readOnly?: boolean
  onValueChange: (value: Cells) => void
}

/** The texts a sheet starts with. */
export const sheetCells = <TRow,>(
  rows: ReadonlyArray<TRow>,
  columns: ReadonlyArray<SheetColumn<TRow>>,
): Cells => rows.map((row) => columns.map((column) => column.text(row)))

/** A table to fill in as in a spreadsheet: arrow keys, blocks of cells, copy, paste and undo. */
export function Sheet<TRow>({
  label,
  columns,
  rows,
  rowKey,
  rowLabel,
  readOnly = false,
  onValueChange,
}: SheetProps<TRow>) {
  const [cells] = useState(() => sheetCells(rows, columns))
  const help = useId()
  return (
    <parts.Root
      defaultValue={cells}
      editable={columns.map(({ error }) => error !== undefined)}
      readOnly={readOnly}
      format={(text, col) => columns[col].format?.(text) ?? text}
      onValueChange={onValueChange}
      onPaste={({ rows: pasted, left }) => {
        if (left > 0) {
          toast.error(
            `Đã dán ${formatCount(pasted)} dòng. ${formatCount(left)} dòng cuối không vừa bảng nên bị bỏ qua.`,
          )
        }
      }}
    >
      <div className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <p id={help} className="mr-auto text-sm text-gray-600 dark:text-gray-400">
            <span className="pointer-coarse:hidden">
              Gõ số rồi nhấn Enter để xuống dòng. Dán được cả cột chép từ Excel.
            </span>
            <span className="hidden pointer-coarse:inline">Chạm vào ô để nhập.</span>
          </p>
          {!readOnly && (
            <>
              <parts.Undo {...undoLook} render={<UiButton />}>
                Hoàn tác
              </parts.Undo>
              <parts.Redo {...undoLook} render={<UiButton />}>
                Làm lại
              </parts.Redo>
            </>
          )}
        </div>
        <div className="max-h-[max(20rem,calc(100dvh-28rem))] overflow-auto rounded-lg border border-(--ui-border) bg-(--ui-background)">
          <parts.Table
            aria-label={label}
            aria-describedby={help}
            className="w-full border-separate border-spacing-0 text-sm select-none"
          >
            <thead className="text-left text-xs text-(--ui-muted-foreground)">
              <tr>
                {columns.map(({ id, header, align }) => (
                  <th
                    key={id}
                    scope="col"
                    className={cn(
                      'sticky top-0 z-10 border-b border-(--ui-border) bg-(--ui-background) px-3 py-2 font-medium',
                      align === 'right' && 'text-right',
                    )}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowKey(row)}>
                  {columns.map((column, col) => (
                    <SheetCell
                      key={column.id}
                      column={column}
                      row={row}
                      place={{ row: rowIndex, col }}
                      inputLabel={`${column.header}, ${rowLabel(row)}`}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </parts.Table>
        </div>
      </div>
    </parts.Root>
  )
}

function SheetCell<TRow>({
  column,
  row,
  place,
  inputLabel,
}: {
  column: SheetColumn<TRow>
  row: TRow
  place: { row: number; col: number }
  inputLabel: string
}) {
  return (
    <parts.Cell
      value={cellKey(place.row, place.col)}
      {...place}
      className={({ text }) =>
        cn(
          'relative scroll-mt-10 border-b border-gray-100 px-3 py-2 outline-none dark:border-gray-800 pointer-coarse:h-11',
          'data-selected:bg-blue-50 dark:data-selected:bg-blue-950',
          'data-active:shadow-[inset_0_0_0_2px_var(--ui-ring)]',
          column.align === 'right' && 'text-right tabular-nums',
          column.error
            ? 'cursor-cell'
            : 'bg-gray-50 text-gray-600 dark:bg-gray-950 dark:text-gray-400',
          column.error?.(text) && 'text-(--ui-destructive)',
          column.className,
        )
      }
    >
      {({ text, editing }) => {
        const error = column.error?.(text)
        const note = column.note?.(text, row)
        return (
          <>
            {text}
            {error ? <span className="block text-xs">{error}</span> : note}
            {editing && (
              <parts.Input
                aria-label={inputLabel}
                autoComplete="off"
                inputMode={column.align === 'right' ? 'numeric' : undefined}
                className={cn(
                  'absolute inset-0 w-full bg-(--ui-background) px-3 text-base text-(--ui-foreground) shadow-[inset_0_0_0_2px_var(--ui-ring)] outline-none select-text md:text-sm',
                  column.align === 'right' && 'text-right',
                )}
              />
            )}
          </>
        )
      }}
    </parts.Cell>
  )
}
