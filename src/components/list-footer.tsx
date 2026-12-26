import type { Page } from '../lib/api/types'
import { pageSizes } from '../lib/crud/list-search'
import type { PageSize } from '../lib/crud/list-search'
import { formatCount } from '../lib/format'
import { SelectField } from './form-fields'
import { Pagination } from './pagination'

interface ListFooterProps {
  result: Page<unknown>
  /** Names the rows in the summary line. */
  noun: { one: string; other: string }
  /** Shows a "Rows per page" select when given. */
  onPageSizeChange?: (pageSize: PageSize) => void
}

/** "Showing 1 to 25 of 400 users", rows per page, and page links. */
export function ListFooter({ result, noun, onPageSizeChange }: ListFooterProps) {
  const { items, total, page, pageSize, pageCount } = result
  const first = (page - 1) * pageSize + 1
  const last = first + items.length - 1

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm text-gray-600 tabular-nums dark:text-gray-400">
        Showing {formatCount(first)} to {formatCount(last)} of {formatCount(total)}{' '}
        {total === 1 ? noun.one : noun.other}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        {onPageSizeChange && (
          <SelectField
            label="Rows per page"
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
