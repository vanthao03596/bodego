import type { Page, SortDirection } from './types'

export function paginate<T>(rows: ReadonlyArray<T>, page: number, pageSize: number): Page<T> {
  const start = (page - 1) * pageSize
  return {
    items: rows.slice(start, start + pageSize),
    total: rows.length,
    page,
    pageSize,
    pageCount: Math.ceil(rows.length / pageSize),
  }
}

type SortValue = string | number | null

/** Builds a comparator from per-key accessors. Nulls always sort last; ties fall back to `id`. */
export function sortBy<T extends { id: number }, TKey extends string>(
  accessors: Record<TKey, (row: T) => SortValue>,
  key: TKey,
  dir: SortDirection,
) {
  const sign = dir === 'asc' ? 1 : -1
  const read = accessors[key]

  return (a: T, b: T) => {
    const left = read(a)
    const right = read(b)
    if (left === right) return a.id - b.id
    if (left === null) return 1
    if (right === null) return -1
    const order =
      typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right))
    return order * sign || a.id - b.id
  }
}
