import { useMutation } from '@tanstack/react-query'
import { useSearch } from '@tanstack/react-router'

import type { Page, QueryParams } from '../lib/api/types'
import { fetchAll } from '../lib/crud/fetch-all'
import { formatCount } from '../lib/format'
import { useColumns } from '../lib/list-settings'
import { errorMessage } from '../lib/utils'
import { Button } from './button'
import { DownloadIcon } from './icons'
import type { ListColumn } from './list'
import { toast } from './toaster'
import { BusyLabel } from './ui'

const MAX_ROWS = 10_000

interface ExportButtonProps<TRow> {
  list: string
  columns: ReadonlyArray<ListColumn<TRow, string>>
  /** The start of the file's name, e.g. `don-hang`. */
  name: string
  rows: (query: QueryParams) => Promise<Page<TRow>>
}

/** Saves the list as an Excel file: every page of it, with the filters, order and columns on screen. */
export function ExportButton<TRow extends { id: PropertyKey }>({
  list,
  columns,
  name,
  rows,
}: ExportButtonProps<TRow>) {
  const search = useSearch({ strict: false, structuralSharing: false })
  const { ordered, hidden } = useColumns(list, columns)
  const save = useMutation({
    mutationFn: async () => {
      const fields = ordered
        .filter(({ id }) => !hidden.has(id))
        .flatMap(({ header, value }) =>
          typeof value === 'function' ? [[header, value] as const] : Object.entries(value),
        )
      const [{ writeXlsx }, found] = await Promise.all([
        import('../lib/xlsx'),
        fetchAll(rows, search, MAX_ROWS),
      ])
      const file = writeXlsx(
        fields.map(([header]) => header),
        found.rows.map((row) => fields.map(([, value]) => value(row))),
      )
      download(file, `${name}-${new Date().toLocaleDateString('sv')}.xlsx`)
      return found
    },
    onSuccess: ({ rows: saved, total }) => {
      if (total > saved.length && saved.length === MAX_ROWS) {
        toast.error(
          `File chỉ có ${formatCount(MAX_ROWS)} dòng đầu trong ${formatCount(total)} dòng. Hãy lọc bớt rồi xuất từng phần.`,
        )
      } else toast.success(`Đã xuất ${formatCount(saved.length)} dòng.`)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
  return (
    <Button disabled={save.isPending} onClick={() => save.mutate()}>
      <DownloadIcon />
      <BusyLabel busy={save.isPending}>Xuất file</BusyLabel>
    </Button>
  )
}

function download(file: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  // Some browsers read it only after this.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
