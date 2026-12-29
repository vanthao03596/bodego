import type { Page, QueryParams } from '../api/types'
import { viewSearch } from '../list-settings'

const pageSize = 100
/** Requests at a time, so that a long list doesn't keep the API from answering anyone else. */
const parallel = 4

/** Reads every page of a list with these filters, up to `limit` rows, as if it were one page. */
export async function fetchAll<TRow extends { id: PropertyKey }>(
  list: (query: QueryParams) => Promise<Page<TRow>>,
  search: object,
  limit = 10_000,
) {
  const read = (page: number) => list({ ...viewSearch(search), page, pageSize })
  const first = await read(1)
  const pages = Math.ceil(Math.min(first.total, limit) / pageSize)
  const parts = [first.items]
  for (let next = 2; next <= pages; next += parallel) {
    const numbers = Array.from({ length: Math.min(parallel, pages - next + 1) }, (_, i) => next + i)
    parts.push(...(await Promise.all(numbers.map(read))).map(({ items }) => items))
  }
  // A row that was added meanwhile moves the others, so one can be on two pages.
  const rows = new Map(parts.flat().map((row) => [row.id, row]))
  return { items: [...rows.values()].slice(0, limit), total: first.total }
}
