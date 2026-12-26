import { z } from 'zod'

import { sortDirections } from '../api/types'
import type { SortDirection } from '../api/types'

export const pageSizes = [10, 25, 50, 100] as const
export type PageSize = (typeof pageSizes)[number]

interface ListSearchOptions<TSortKey extends string, TFilters extends z.ZodRawShape> {
  sortKeys: readonly [TSortKey, ...Array<TSortKey>]
  defaultSort: NoInfer<TSortKey>
  defaultDir?: SortDirection
  defaultPageSize?: PageSize
  /**
   * Extra search params for this list. Give each one a `.catch()` so a
   * hand-edited URL falls back to a default instead of erroring, e.g.
   * `status: z.enum(statuses).optional().catch(undefined)`.
   */
  filters: TFilters
}

/**
 * The search params every list page shares (`q`, `sort`, `dir`, `page`,
 * `pageSize`, `view`) plus its own filters. Every field has a default and a `.catch()`,
 * so links only pass what they change. Pass `defaults` to `stripSearchParams`
 * to keep default values out of the URL.
 */
export function createListSearch<const TSortKey extends string, TFilters extends z.ZodRawShape>(
  options: ListSearchOptions<TSortKey, TFilters>,
) {
  const dir: SortDirection = options.defaultDir ?? 'asc'
  const pageSize: PageSize = options.defaultPageSize ?? 25
  const defaults = { q: '', sort: options.defaultSort, dir, page: 1, pageSize }

  const schema = z.object({
    q: z.string().trim().max(100).default(defaults.q).catch(defaults.q),
    sort: z.enum(options.sortKeys).default(defaults.sort).catch(defaults.sort),
    dir: z.enum(sortDirections).default(defaults.dir).catch(defaults.dir),
    page: z.number().int().min(1).default(defaults.page).catch(defaults.page),
    pageSize: z.literal(pageSizes).default(defaults.pageSize).catch(defaults.pageSize),
    // The person's own tab that is open, if any (`lib/list-settings.ts`).
    view: z.number().int().positive().optional().catch(undefined),
    ...options.filters,
  })

  return { schema, defaults }
}
