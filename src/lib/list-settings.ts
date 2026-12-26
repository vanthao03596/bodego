import {
  hashKey,
  mutationOptions,
  queryOptions,
  useMutation,
  useQuery,
} from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { useSearch } from '@tanstack/react-router'
import { z } from 'zod'

import { http } from './api/http'

/*
 * How the signed-in person set up the lists: filters saved as tabs of their own, and
 * the columns they chose. The API keeps both, so they are the same on every device.
 */

const savedViewSchema = z.object({
  id: z.number().int(),
  /** The path of the list's route, e.g. `price-lists`. */
  list: z.string(),
  name: z.string(),
  /** The search params that open it: filters and sorting. */
  search: z.record(z.string(), z.unknown()),
})
export type SavedView = z.infer<typeof savedViewSchema>

const listColumnsSchema = z.object({
  list: z.string(),
  /** Every column, hidden ones too. */
  ordered: z.array(z.string()),
  hidden: z.array(z.string()),
})
type ListColumns = z.infer<typeof listColumnsSchema>

const listSettingsSchema = z.object({
  views: z.array(savedViewSchema),
  columns: z.array(listColumnsSchema),
})
type ListSettings = z.infer<typeof listSettingsSchema>

export const listSettingsQuery = queryOptions({
  queryKey: ['list-settings'],
  queryFn: ({ signal }) => http.get('/list-settings', listSettingsSchema, { signal }),
})
const { queryKey } = listSettingsQuery

const change = (client: QueryClient, next: (settings: ListSettings) => ListSettings) =>
  client.setQueryData(queryKey, (settings) => settings && next(settings))

export const createView = () =>
  mutationOptions({
    mutationFn: (body: Omit<SavedView, 'id'>) =>
      http.post('/saved-views', savedViewSchema, { body }),
    onSuccess: (view, _body, _onMutateResult, { client }) =>
      change(client, (all) => ({ ...all, views: [...all.views, view] })),
  })

export const updateView = (id: number) =>
  mutationOptions({
    mutationFn: (body: Partial<Pick<SavedView, 'name' | 'search'>>) =>
      http.patch(`/saved-views/${id}`, savedViewSchema, { body }),
    onSuccess: (view, _body, _onMutateResult, { client }) =>
      change(client, (all) => ({
        ...all,
        views: all.views.map((other) => (other.id === id ? view : other)),
      })),
  })

export const deleteView = (id: number) =>
  mutationOptions({
    mutationFn: () => http.delete(`/saved-views/${id}`),
    onSuccess: (_data, _variables, _onMutateResult, { client }) =>
      change(client, (all) => ({ ...all, views: all.views.filter((view) => view.id !== id) })),
  })

/** Shows the choice at once and saves it behind. Null goes back to the usual columns. */
export const useSaveColumns = (list: string) =>
  useMutation({
    // One after the other, so that the last choice is the one that stays.
    scope: { id: `list-columns-${list}` },
    mutationFn: async (columns: Omit<ListColumns, 'list'> | null) => {
      if (columns) await http.put(`/list-columns/${list}`, listColumnsSchema, { body: columns })
      else await http.delete(`/list-columns/${list}`)
    },
    onMutate: async (columns, { client }) => {
      await client.cancelQueries({ queryKey })
      change(client, (all) => ({
        ...all,
        columns: [
          ...all.columns.filter((other) => other.list !== list),
          ...(columns ? [{ list, ...columns }] : []),
        ],
      }))
    },
    onError: (_error, _columns, _onMutateResult, { client }) =>
      client.invalidateQueries({ queryKey }),
  })

/** The person's own tabs of a list. */
export function useSavedViews(list: string | undefined) {
  const { data } = useQuery(listSettingsQuery)
  return data?.views.filter((view) => view.list === list) ?? []
}

/** The person's own tab that is open. A link from a colleague can name one that isn't theirs. */
export function useOpenView(list: string | undefined) {
  const { view: id } = useSearch({ strict: false })
  return useSavedViews(list).find((view) => view.id === id)
}

/** What a view keeps of the search params: not the page, nor filters that aren't set. */
export function viewSearch(search: object): SavedView['search'] {
  const { view: _view, page: _page, pageSize: _size, ...rest } = search as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(rest).filter(
      ([, value]) =>
        value !== undefined && value !== '' && !(Array.isArray(value) && value.length === 0),
    ),
  )
}

/** Whether two sets of search params show the same rows. */
export const sameView = (a: object, b: object) =>
  hashKey([viewSearch(a)]) === hashKey([viewSearch(b)])

interface AnyColumn {
  id: string
  startsHidden?: boolean
}

/**
 * All columns in the order the person chose, and which of them are hidden. The first
 * one names the row, so it always stays. One added to the app since comes after the
 * column it follows in the code.
 */
export function arrangeColumns<T extends AnyColumn>(
  columns: ReadonlyArray<T>,
  chosen: Omit<ListColumns, 'list'> | undefined,
) {
  const [first, ...rest] = columns
  const known = new Set(chosen?.ordered)
  const ordered = (chosen?.ordered ?? []).flatMap((id) => rest.find((one) => one.id === id) ?? [])
  rest.forEach((column, index) => {
    if (known.has(column.id)) return
    ordered.splice(index === 0 ? 0 : ordered.indexOf(rest[index - 1]) + 1, 0, column)
  })
  const hidden = new Set(
    rest
      .filter(({ id, startsHidden }) =>
        known.has(id) ? chosen?.hidden.includes(id) : startsHidden,
      )
      .map(({ id }) => id),
  )
  return { ordered: [first, ...ordered], hidden }
}

export function useColumns<T extends AnyColumn>(list: string, columns: ReadonlyArray<T>) {
  const { data } = useQuery(listSettingsQuery)
  const chosen = data?.columns.find((other) => other.list === list)
  return { ...arrangeColumns(columns, chosen), changed: chosen !== undefined }
}
