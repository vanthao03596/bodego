import { hashKey, useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import type { Key } from 'react'

import type { Page, QueryParams } from './api/types'
import { fetchAll } from './crud/fetch-all'
import { viewSearch } from './list-settings'

/** As many as the dialogs and the API handle well at once. */
export const MAX_SELECTED = 500

/**
 * The selected rows of a list. Only those on screen count, not ones left behind on
 * another page, until someone asks for every row that matches the filters.
 */
export function useListSelection<TRow extends { id: number }>({
  data,
  search,
  list,
}: {
  data: Page<TRow>
  search: object
  list: (query: QueryParams) => Promise<Page<TRow>>
}) {
  const [keys, setKeys] = useState<ReadonlySet<Key>>(new Set())
  const [all, setAll] = useState<{ filters: string; rows: Array<TRow> } | null>(null)
  const { sort: _sort, dir: _dir, ...filters } = viewSearch(search)
  const scope = hashKey([filters])

  const clear = () => {
    setKeys(new Set())
    setAll(null)
  }
  // With other filters these are no longer the rows that match.
  if (all && all.filters !== scope) clear()

  const load = useMutation({
    mutationFn: async () => {
      const { items } = await fetchAll(list, search, MAX_SELECTED)
      return { filters: scope, rows: items }
    },
    onSuccess: (loaded) => {
      setAll(loaded)
      setKeys(new Set(loaded.rows.map(({ id }) => id)))
    },
  })

  // The rows on screen are the newest.
  const known = new Map([...(all?.rows ?? []), ...data.items].map((row) => [row.id, row]))
  const pageSelected = data.items.length > 0 && data.items.every(({ id }) => keys.has(id))
  return {
    keys,
    onChange: setKeys,
    clear,
    rows: [...known.values()].filter(({ id }) => keys.has(id)),
    /** Whether rows that aren't on screen are selected. */
    beyondPage: all !== null,
    /** To select the rows of every page, once all of this one are. */
    more:
      pageSelected && !all && data.total > data.items.length
        ? {
            count: Math.min(data.total, MAX_SELECTED),
            total: data.total,
            pending: load.isPending,
            error: load.error,
            select: () => load.mutate(),
          }
        : undefined,
  }
}
type ListSelection = ReturnType<typeof useListSelection>
export type SelectMore = ListSelection['more']
/** What the bar with the actions needs of it. */
export type BulkSelection = Pick<ListSelection, 'clear' | 'more' | 'beyondPage'>
