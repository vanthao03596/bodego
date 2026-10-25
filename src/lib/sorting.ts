import type { SortDirection } from '../api/types'

/**
 * Clicking the sorted column flips its direction; clicking another column
 * starts at that column's natural direction (A-Z for names, newest first for dates).
 */
export function nextSort<TKey extends string>(
  current: { sort: TKey; dir: SortDirection },
  column: TKey,
  initial: SortDirection,
): { sort: TKey; dir: SortDirection } {
  if (current.sort !== column) return { sort: column, dir: initial }
  return { sort: column, dir: current.dir === 'asc' ? 'desc' : 'asc' }
}

export function ariaSort(direction: SortDirection | false) {
  if (direction === 'asc') return 'ascending'
  if (direction === 'desc') return 'descending'
  return undefined
}
