import { useMutation } from '@tanstack/react-query'
import { useSearch } from '@tanstack/react-router'

import type { Page, QueryParams } from '../lib/api/types'
import { useCan } from '../lib/auth/auth'
import { download } from '../lib/download'
import { formatCount, today } from '../lib/format'
import { useColumns, viewSearch } from '../lib/list-settings'
import { useIsPhone } from '../lib/use-is-phone'
import { errorMessage } from '../lib/utils'
import { Button } from './button'
import { DownloadIcon } from './icons'
import type { ListColumn } from './list'
import { toast } from './toaster'
import { BusyLabel } from './ui'
import { t } from '../lib/text'

/** For who may export, but not on a phone, which has no room for the button and little use. */
export function useCanExport() {
  const may = useCan('export')
  return !useIsPhone() && may
}

interface ExportButtonProps<TRow> {
  list: string
  columns: ReadonlyArray<ListColumn<TRow, string>>
  /** The start of the file's name, e.g. `don-hang`. */
  name: string
  rows: (query: QueryParams) => Promise<Page<TRow>>
}

/** Saves the list as an Excel file: all of it, with the filters, order and columns on screen. */
export function ExportButton<TRow>({ list, columns, name, rows }: ExportButtonProps<TRow>) {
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
        rows(viewSearch(search) as QueryParams),
      ])
      const file = writeXlsx(
        fields.map(([header]) => header),
        found.items.map((row) => fields.map(([, value]) => value(row))),
      )
      download(file, `${name}-${today()}.xlsx`)
      return found
    },
    onSuccess: ({ items: saved, total }) => {
      if (total > saved.length) {
        toast.error(
          t('File chỉ có {count} dòng đầu trong {total} dòng. Hãy lọc bớt rồi xuất từng phần.', {
            count: formatCount(saved.length),
            total: formatCount(total),
          }),
        )
      } else toast.success(t('Đã xuất {count} dòng.', { count: formatCount(saved.length) }))
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
  return (
    <Button disabled={save.isPending} onClick={() => save.mutate()}>
      <DownloadIcon />
      <BusyLabel busy={save.isPending}>{t('Xuất file')}</BusyLabel>
    </Button>
  )
}
