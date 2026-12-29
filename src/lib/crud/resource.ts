import { hashKey, mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import type { z } from 'zod'

import { ApiError } from '../api/errors'
import { http } from '../api/http'
import { pageSchema } from '../api/types'
import type { Id, QueryParams } from '../api/types'
import { fetchAll } from './fetch-all'
import { isOutdated } from './seen'

interface ResourceOptions<TItem extends { id: Id }, TCreate, TUpdate, TRow extends { id: Id }> {
  /** First element of every query key for this resource, e.g. `'users'`. */
  key: string
  /** Collection path on the API, e.g. `'/users'`. Items live at `${path}/${id}`. */
  path: string
  /** Validates a complete item: what the detail endpoint and every write return. */
  schema: z.ZodType<TItem>
  /** Validates the rows of the list, when they have other fields than the item. */
  row?: z.ZodType<TRow>
  /**
   * Payload schemas for create and update. Leave out for a read-only resource,
   * and for one whose form schema turns text into other values: a payload can't
   * go through that twice, so such a schema doesn't compile here.
   */
  input?: { create: z.ZodType<TCreate, TCreate>; update: z.ZodType<TUpdate, TUpdate> }
}

/**
 * Endpoints, query keys and query options for one REST collection:
 *
 *   GET    /path?q=&sort=&dir=&page=&pageSize=&<filters>   -> Page<Item>
 *   GET    /path/export?<the same>                          -> Page<Item> with all rows, for lists with a file
 *   GET    /path/:id                                        -> Item, 404 if missing
 *   POST   /path                                            -> Item
 *   PATCH  /path/:id                                        -> Item
 *   DELETE /path/:id
 *
 * Read endpoints are exposed as `queryOptions`. A route builds the ones it needs
 * in its `context` function, its loader prefetches them, and its components read
 * the same options, so the two can't ask for different data.
 *
 * Write endpoints are exposed as `mutations`, options for `useMutation` that
 * also bring the cache up to date. POST and PATCH must answer with the complete
 * saved item, because it's cached as that item's detail.
 */
export function createResource<
  TItem extends { id: Id },
  TCreate = never,
  TUpdate = TCreate,
  TRow extends { id: Id } = TItem,
>(options: ResourceOptions<TItem, TCreate, TUpdate, TRow>) {
  const { key, path, schema, input } = options
  // Without `row`, TRow is TItem.
  const listSchema = pageSchema((options.row ?? schema) as z.ZodType<TRow>)
  const itemPath = (id: TItem['id']) => `${path}/${encodeURIComponent(String(id))}`

  const api = {
    list: (query: QueryParams, signal?: AbortSignal) =>
      http.get(path, listSchema, { query, signal }),
    /** All rows of the list at once, for a file. Needs the permission to export, and is logged. */
    export: (query: QueryParams) => http.get(`${path}/export`, listSchema, { query }),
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
    // Which tab is open changes nothing about the rows.
    list: ({ view: _view, ...query }: QueryParams) =>
      queryOptions({
        queryKey: keys.list(query),
        queryFn: ({ signal }) => api.list(query, signal),
      }),
    /** Every row, however many pages that takes, for choosing one of them. */
    all: (query: QueryParams = {}) =>
      queryOptions({
        queryKey: [...keys.lists, 'all', query] as const,
        queryFn: ({ signal }) => fetchAll((page) => api.list(page, signal), query),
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
   * Marks cached data out of date after a write. `mutations` below call it for
   * create, update and delete; call it yourself after any other write (an
   * "archive" or "resend invite" endpoint, say).
   *
   * Every cached query is invalidated, because other resources (a dashboard,
   * say) may include this one's data. Loaders fetch invalidated data again
   * before showing it (`lib/route-loading.ts`), so no page opens with outdated
   * values. The queries on screen refetch now. `except` leaves one record's
   * detail query alone.
   */
  async function invalidate(queryClient: QueryClient, { except }: { except?: TItem['id'] } = {}) {
    const exceptHash = except === undefined ? undefined : hashKey(keys.detail(except))
    await queryClient.invalidateQueries({ predicate: (query) => query.queryHash !== exceptHash })
  }

  /**
   * After a create or update. The API answers with the saved item, so it goes
   * straight into the cache as that item's detail: the page that shows it next
   * opens without another request. Everything else is invalidated.
   */
  async function saved(queryClient: QueryClient, item: TItem) {
    const { queryKey } = queries.detail(item.id)
    // A fetch that started before the save would put the old values back when it lands.
    await queryClient.cancelQueries({ queryKey, exact: true })
    queryClient.setQueryData(queryKey, item)
    await invalidate(queryClient, { except: item.id })
  }

  /**
   * After a delete. The deleted record is still on screen, so its detail query
   * is marked out of date but not refetched (that would be a 404). Once the
   * page has moved on, remove it from the cache:
   * `queryClient.removeQueries({ queryKey: keys.detail(id), exact: true })`.
   */
  async function removed(queryClient: QueryClient, id: TItem['id']) {
    const queryKey = keys.detail(id)
    await queryClient.cancelQueries({ queryKey, exact: true })
    await queryClient.invalidateQueries({ queryKey, exact: true, refetchType: 'none' })
    await invalidate(queryClient, { except: id })
  }

  /**
   * Options for `useMutation`. Each one keeps the cache correct in its own
   * `onSuccess`, which finishes before the mutation settles. A page adds what
   * happens next (navigating away, say) in the `mutate` call's callbacks:
   *
   *   const save = useMutation(resource.mutations.update(id))
   *   save.mutate(values, { onSuccess: () => navigate(...) })
   */
  const mutations = {
    create: () =>
      mutationOptions({
        mutationFn: (values: TCreate) => api.create(values),
        onSuccess: (item, _values, _onMutateResult, { client }) => saved(client, item),
      }),
    update: (id: TItem['id']) =>
      mutationOptions({
        mutationFn: (values: TUpdate) => api.update(id, values),
        onSuccess: (item, _values, _onMutateResult, { client }) => saved(client, item),
        // So that the page has the new version by the time the user asks for it.
        onError: (error, _values, _onMutateResult, { client }) =>
          isOutdated(error) ? invalidate(client) : undefined,
      }),
    remove: (id: TItem['id']) =>
      mutationOptions({
        mutationFn: () => api.remove(id),
        onSuccess: (_data, _variables, _onMutateResult, { client }) => removed(client, id),
      }),
  }

  /** A POST to `/path/:id/<action>` that answers with the changed item, like shipping an order. */
  function action<TBody = void>(id: TItem['id'], name: string) {
    return mutationOptions({
      mutationFn: (body: TBody) => http.post(`${itemPath(id)}/${name}`, schema, { body }),
      onSuccess: (item, _body, _onMutateResult, { client }) => saved(client, item),
    })
  }

  return { key, keys, api, queries, mutations, action, saved, invalidate }
}
