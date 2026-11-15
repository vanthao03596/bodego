import { queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import type { z } from 'zod'

import { ApiError } from '../api/errors'
import { http } from '../api/http'
import { pageSchema } from '../api/types'
import type { Id, QueryParams } from '../api/types'

interface ResourceOptions<TItem extends { id: Id }, TCreate, TUpdate> {
  /** First element of every query key for this resource, e.g. `'users'`. */
  key: string
  /** Collection path on the API, e.g. `'/users'`. Items live at `${path}/${id}`. */
  path: string
  /** Validates every item the API returns. */
  schema: z.ZodType<TItem>
  /** Payload schemas for create and update. Leave out for a read-only resource. */
  input?: { create: z.ZodType<TCreate>; update: z.ZodType<TUpdate> }
}

/**
 * Endpoints, query keys and query options for one REST collection:
 *
 *   GET    /path?q=&sort=&dir=&page=&pageSize=&<filters>   -> Page<Item>
 *   GET    /path/:id                                        -> Item, 404 if missing
 *   POST   /path                                            -> Item
 *   PATCH  /path/:id                                        -> Item
 *   DELETE /path/:id
 *
 * Read endpoints are exposed as `queryOptions`. A route builds the ones it needs
 * in its `context` function, its loader prefetches them, and its components read
 * the same options, so the two can't ask for different data.
 */
export function createResource<TItem extends { id: Id }, TCreate = never, TUpdate = TCreate>(
  options: ResourceOptions<TItem, TCreate, TUpdate>,
) {
  const { key, path, schema, input } = options
  const listSchema = pageSchema(schema)
  const itemPath = (id: TItem['id']) => `${path}/${encodeURIComponent(String(id))}`

  const api = {
    list: (query: QueryParams, signal?: AbortSignal) =>
      http.get(path, listSchema, { query, signal }),
    get: (id: TItem['id'], signal?: AbortSignal) => http.get(itemPath(id), schema, { signal }),
    // Payloads go through the same schema the form validated with, which also
    // strips any fields the API doesn't expect.
    create: (values: TCreate) =>
      http.post(path, schema, { body: input ? input.create.parse(values) : values }),
    update: (id: TItem['id'], values: TUpdate) =>
      http.patch(itemPath(id), schema, { body: input ? input.update.parse(values) : values }),
    remove: (id: TItem['id']) => http.delete(itemPath(id)),
  }

  /** `{ queryKey: keys.all }` matches every query of this resource. */
  const keys = {
    all: [key] as const,
    lists: [key, 'list'] as const,
    list: (query: QueryParams) => [key, 'list', query] as const,
    detail: (id: TItem['id']) => [key, 'detail', id] as const,
  }

  const queries = {
    list: (query: QueryParams) =>
      queryOptions({
        queryKey: keys.list(query),
        queryFn: ({ signal }) => api.list(query, signal),
      }),
    // A missing record throws `notFound()`, so the route's loader rejects with it
    // and its not-found boundary renders. Components only ever see an item.
    detail: (id: TItem['id']) =>
      queryOptions({
        queryKey: keys.detail(id),
        queryFn: async ({ signal }) => {
          try {
            return await api.get(id, signal)
          } catch (error) {
            if (error instanceof ApiError && error.status === 404) throw notFound()
            throw error
          }
        },
      }),
  }

  /**
   * Brings the cache up to date after a successful write. Lists that aren't on
   * screen are dropped, so the next visit loads them fresh instead of flashing
   * a stale page first. Every other query is marked stale, because other
   * resources (a dashboard, say) may include this one's data. The queries on
   * screen refetch now unless `refetchActive` is false, which a delete needs:
   * the deleted record is still on screen and would refetch into a 404.
   */
  async function invalidate(queryClient: QueryClient, { refetchActive = true } = {}) {
    queryClient.removeQueries({ queryKey: keys.lists, type: 'inactive' })
    await queryClient.invalidateQueries({ refetchType: refetchActive ? 'active' : 'none' })
  }

  return { key, keys, api, queries, invalidate }
}
