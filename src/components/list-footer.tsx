import type { Page } from '../lib/api/types'
import { pageSizes } from '../lib/crud/list-search'
import type { PageSize } from '../lib/crud/list-search'
import { counted } from '../lib/format'
import { SelectField } from './form-fields'
import { Pagination } from './pagination'
import { m } from '../lib/text'
import type { Noun } from '../lib/text'

interface ListFooterProps {
  result: Page<unknown>
  /** Names the rows in the summary line. */
  noun: Noun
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
        {m.rows_shown({
          first: counted(first),
          last: counted(last),
          total: counted(total),
          noun: noun({ count: total }),
        })}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        {onPageSizeChange && (
          <SelectField
            label={m.rows_per_page()}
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
