import { useState } from 'react'
import type { ZodType } from 'zod'

import { FormDialog } from '../form-dialog'
import { Sheet, sheetCells } from './index'
import type { SheetColumn } from './index'
import { t } from '../../lib/text'

/** Checks a cell like the form does. One that's still empty is the form's to point out. */
export const errorOf = (field: ZodType) => (text: string) =>
  text === '' ? undefined : field.safeParse(text).error?.issues[0].message

interface SheetDialogProps<TRow> {
  title: string
  columns: ReadonlyArray<SheetColumn<TRow>>
  rows: ReadonlyArray<TRow>
  rowLabel: (row: TRow) => string
  /** Called for each row that changed, with the new texts by the id of their column. */
  onApply: (index: number, changes: Partial<Record<string, string>>) => void
  onClose: () => void
}

/** Fills in the rows of a form in a sheet. The form still has to be saved. */
export function SheetDialog<TRow>({
  title,
  columns,
  rows,
  rowLabel,
  onApply,
  onClose,
}: SheetDialogProps<TRow>) {
  const [before] = useState(() => sheetCells(rows, columns))
  const [cells, setCells] = useState(before)
  const wrong = cells.some((texts) =>
    texts.some((text, col) => columns[col].error?.(text) !== undefined),
  )
  return (
    <FormDialog
      title={title}
      submitLabel={t('Áp dụng')}
      wide="table"
      keepOnEscape={cells !== before}
      pending={false}
      error={null}
      disabled={cells === before || wrong}
      onSubmit={() => {
        cells.forEach((texts, index) => {
          const changes = columns.flatMap(({ id }, col) =>
            texts[col] === before[index][col] ? [] : [[id, texts[col]] as const],
          )
          if (changes.length > 0) onApply(index, Object.fromEntries(changes))
        })
        onClose()
      }}
      onClose={onClose}
    >
      <Sheet
        label={title}
        columns={columns}
        rows={rows}
        rowKey={(row) => rows.indexOf(row)}
        rowLabel={rowLabel}
        onValueChange={setCells}
      />
    </FormDialog>
  )
}
