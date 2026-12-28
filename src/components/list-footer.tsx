import type { Page } from '../lib/api/types'
import { pageSizes } from '../lib/crud/list-search'
import type { PageSize } from '../lib/crud/list-search'
import { formatCount } from '../lib/format'
import { SelectField } from './form-fields'
import { Pagination } from './pagination'
import { t } from '../lib/text'

interface ListFooterProps {
  result: Page<unknown>
  /** Names the rows in the summary line. */
  noun: string
  /** Shows a "Số dòng mỗi trang" select when given. */
  onPageSizeChange?: (pageSize: PageSize) => void
}

/** "Hiển thị 1 đến 25 trong 400 đơn hàng", rows per page, and page links. */
export function ListFooter({ result, noun, onPageSizeChange }: ListFooterProps) {
  const { items, total, page, pageSize, pageCount } = result
  const first = (page - 1) * pageSize + 1
  const last = first + items.length - 1

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm text-muted-foreground tabular-nums">
        {t('Hiển thị {first} đến {last} trong {total} {noun}', {
          first: formatCount(first),
          last: formatCount(last),
          total: formatCount(total),
          noun,
        })}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        {onPageSizeChange && (
          <SelectField
            label={t('Số dòng mỗi trang')}
            className="flex-row items-center gap-2 whitespace-nowrap"
            options={pageSizes.map((size) => ({ value: String(size), label: String(size) }))}
            value={String(pageSize)}
            onValueChange={(value) => {
              const next = pageSizes.find((size) => size === Number(value))
              if (next) onPageSizeChange(next)
            }}
          />
        )}
        <Pagination page={page} pageCount={pageCount} />
      </div>
    </div>
  )
}
