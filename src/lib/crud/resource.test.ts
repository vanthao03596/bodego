import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import type { QueryKey, QueryObserverOptions } from '@tanstack/react-query'
import { isNotFound } from '@tanstack/react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { deferred, fail, stubApi } from '../../test/api-stub'
import type { StubRequest } from '../../test/api-stub'
import { ApiError } from '../api/errors'
import { createResource } from './resource'

const thingSchema = z.object({ id: z.number(), name: z.string() })
const thingInputSchema = z.object({ name: z.string().min(1) })
type Thing = z.infer<typeof thingSchema>

const things = createResource({
  key: 'things',
  path: '/things',
  schema: thingSchema,
  input: { create: thingInputSchema, update: thingInputSchema },
})

const page = (items: Array<Thing>) => ({ items, total: items.length, page: 1, pageSize: 25, pageCount: 1 })
const listQuery = { page: 1 }
const otherKey = ['dashboard', 'summary']

let queryClient: QueryClient

/** A small in-memory `/things` API. Tests change `rows` to play the server. */
let rows: Array<Thing>
function thingsApi({ method, path, body }: StubRequest): unknown {
  const id = Number(path.split('/')[2])
  if (path === '/dashboard') return { count: rows.length }
  if (method === 'GET' && path === '/things') return page(rows)
  if (method === 'POST' && path === '/things') {
    const created = { id: rows.length + 1, ...thingInputSchema.parse(body) }
    rows = [...rows, created]
    return created
  }
  const row = rows.find((candidate) => candidate.id === id)
  if (!row) return fail(404, { message: 'No such thing.' })
  if (method === 'GET') return row
  if (method === 'PATCH') {
    const updated = { ...row, ...thingInputSchema.parse(body) }
    rows = rows.map((candidate) => (candidate.id === id ? updated : candidate))
    return updated
  }
  if (method === 'DELETE') {
    rows = rows.filter((candidate) => candidate.id !== id)
    return undefined
  }
  return fail(405)
}

const mutate = <TData, TVariables>(
  options: ConstructorParameters<typeof MutationObserver<TData, Error, TVariables>>[1],
  variables: TVariables,
) => new MutationObserver(queryClient, options).mutate(variables)

/** Keeps a query "on screen", the way a mounted component does. */
function observe<TQueryFnData, TError, TData, TQueryData, TQueryKey extends QueryKey>(
  options: QueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
) {
  return new QueryObserver(queryClient, options).subscribe(() => {})
}

const isInvalidated = (queryKey: QueryKey) => queryClient.getQueryState(queryKey)?.isInvalidated

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } })
  rows = [
    { id: 1, name: 'First' },
    { id: 2, name: 'Second' },
  ]
})

describe('queries', () => {
  it('loads a list with its query parameters', async () => {
    const calls = stubApi(thingsApi)
    const result = await queryClient.query(things.queries.list({ q: 'fir', page: 2, status: ['a', 'b'] }))

    expect(result.items).toHaveLength(2)
    expect(calls).toEqual(['GET /things?q=fir&page=2&status=a&status=b'])
  })

  it('rejects with notFound() for a record that does not exist', async () => {
    stubApi(thingsApi)
    const error: unknown = await queryClient.query(things.queries.detail(99)).catch((caught: unknown) => caught)

    expect(isNotFound(error)).toBe(true)
  })

  it('rejects with the ApiError for any other failure', async () => {
    stubApi(() => fail(500, { message: 'Broken.' }))
    const error: unknown = await queryClient.query(things.queries.detail(1)).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(isNotFound(error)).toBe(false)
  })

  it('rejects a response that does not match the schema', async () => {
    stubApi(() => ({ id: 'one', name: 'First' }))
    const logged: Array<unknown> = []
    const original = console.error
    console.error = (message: unknown) => logged.push(message)
    try {
      await expect(queryClient.query(things.queries.detail(1))).rejects.toThrow('unexpected response')
    } finally {
      console.error = original
    }
    expect(logged).toHaveLength(1)
  })
})

describe('mutations.create', () => {
  it('caches the created item as its detail, so its page needs no request', async () => {
    const calls = stubApi(thingsApi)
    const created = await mutate(things.mutations.create(), { name: 'Third' })

    expect(created).toEqual({ id: 3, name: 'Third' })
    expect(queryClient.getQueryData(things.keys.detail(3))).toEqual(created)
    expect(isInvalidated(things.keys.detail(3))).toBe(false)

    // Reading it the way a loader does is answered from the cache.
    await queryClient.query({ ...things.queries.detail(3), staleTime: Infinity })
    expect(calls).toEqual(['POST /things'])
  })

  it('invalidates every other cached query, of this resource and of others', async () => {
    stubApi(thingsApi)
    await queryClient.query(things.queries.list(listQuery))
    await queryClient.query(things.queries.detail(1))
    queryClient.setQueryData(otherKey, { count: 2 })

    await mutate(things.mutations.create(), { name: 'Third' })

    expect(isInvalidated(things.keys.list(listQuery))).toBe(true)
    expect(isInvalidated(things.keys.detail(1))).toBe(true)
    expect(isInvalidated(otherKey)).toBe(true)
  })

  it('sends only the fields of the input schema', async () => {
    let sent: unknown
    stubApi((request) => {
      sent = request.body
      return { id: 3, name: 'Third' }
    })
    const values: { name: string } = Object.assign({ name: 'Third' }, { extra: 'dropped' })
    await mutate(things.mutations.create(), values)

    expect(sent).toEqual({ name: 'Third' })
  })

  it('leaves the cache alone when the create fails', async () => {
    stubApi((request) => (request.method === 'POST' ? fail(409, { fieldErrors: { name: 'Taken' } }) : thingsApi(request)))
    await queryClient.query(things.queries.list(listQuery))

    const error: unknown = await mutate(things.mutations.create(), { name: 'First' }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error instanceof ApiError && error.fieldErrors).toEqual({ name: 'Taken' })
    expect(isInvalidated(things.keys.list(listQuery))).toBe(false)
    expect(queryClient.getQueryCache().getAll()).toHaveLength(1)
  })
})

describe('mutations.update', () => {
  it('replaces the cached detail with the response, without fetching it again', async () => {
    const calls = stubApi(thingsApi)
    await queryClient.query(things.queries.detail(1))
    const stop = observe(things.queries.detail(1))

    await mutate(things.mutations.update(1), { name: 'Renamed' })

    expect(queryClient.getQueryData(things.keys.detail(1))).toEqual({ id: 1, name: 'Renamed' })
    expect(isInvalidated(things.keys.detail(1))).toBe(false)
    expect(calls).toEqual(['GET /things/1', 'PATCH /things/1'])
    stop()
  })

  it('refetches the other queries on screen before the mutation settles', async () => {
    const calls = stubApi(thingsApi)
    await queryClient.query(things.queries.list(listQuery))
    const stop = observe(things.queries.list(listQuery))

    await mutate(things.mutations.update(1), { name: 'Renamed' })

    expect(calls).toEqual(['GET /things?page=1', 'PATCH /things/1', 'GET /things?page=1'])
    expect(queryClient.getQueryData(things.queries.list(listQuery).queryKey)?.items[0].name).toBe('Renamed')
    expect(isInvalidated(things.keys.list(listQuery))).toBe(false)
    stop()
  })

  it('invalidates queries that are not on screen without fetching them', async () => {
    const calls = stubApi(thingsApi)
    await queryClient.query(things.queries.list(listQuery))
    await queryClient.query(things.queries.detail(2))
    queryClient.setQueryData(otherKey, { count: 2 })
    calls.length = 0

    await mutate(things.mutations.update(1), { name: 'Renamed' })

    expect(calls).toEqual(['PATCH /things/1'])
    expect(isInvalidated(things.keys.list(listQuery))).toBe(true)
    expect(isInvalidated(things.keys.detail(2))).toBe(true)
    expect(isInvalidated(otherKey)).toBe(true)
  })

  it('does not let a fetch that started before the save overwrite the saved item', async () => {
    const slowGet = deferred<Thing>()
    stubApi((request) => (request.method === 'GET' && request.path === '/things/1' ? slowGet.promise : thingsApi(request)))
    queryClient.setQueryData(things.keys.detail(1), { id: 1, name: 'First' })
    const stop = observe(things.queries.detail(1))
    const refetch = queryClient.refetchQueries({ queryKey: things.keys.detail(1), exact: true })

    await mutate(things.mutations.update(1), { name: 'Renamed' })
    // The older response arrives after the save.
    slowGet.resolve({ id: 1, name: 'First' })
    await refetch

    expect(queryClient.getQueryData(things.keys.detail(1))).toEqual({ id: 1, name: 'Renamed' })
    expect(queryClient.getQueryState(things.keys.detail(1))?.fetchStatus).toBe('idle')
    stop()
  })

  it('leaves the cache alone when the update fails', async () => {
    stubApi((request) => (request.method === 'PATCH' ? fail(503) : thingsApi(request)))
    await queryClient.query(things.queries.detail(1))
    await queryClient.query(things.queries.list(listQuery))

    await expect(mutate(things.mutations.update(1), { name: 'Renamed' })).rejects.toBeInstanceOf(ApiError)

    expect(queryClient.getQueryData(things.keys.detail(1))).toEqual({ id: 1, name: 'First' })
    expect(isInvalidated(things.keys.detail(1))).toBe(false)
    expect(isInvalidated(things.keys.list(listQuery))).toBe(false)
  })
})

describe('mutations.remove', () => {
  it('does not refetch the deleted record while it is still on screen', async () => {
    const calls = stubApi(thingsApi)
    await queryClient.query(things.queries.detail(1))
    const stop = observe(things.queries.detail(1))

    await mutate(things.mutations.remove(1), undefined)

    expect(calls).toEqual(['GET /things/1', 'DELETE /things/1'])
    // Still there for the page that shows it, but out of date: a loader that
    // reads it again fetches, and gets the 404.
    expect(queryClient.getQueryData(things.keys.detail(1))).toEqual({ id: 1, name: 'First' })
    expect(isInvalidated(things.keys.detail(1))).toBe(true)
    const error: unknown = await queryClient
      .query({ ...things.queries.detail(1), staleTime: Infinity })
      .catch((caught: unknown) => caught)
    expect(isNotFound(error)).toBe(true)
    stop()
  })

  it('invalidates everything else and refetches what is on screen', async () => {
    const calls = stubApi(thingsApi)
    await queryClient.query(things.queries.list(listQuery))
    await queryClient.query(things.queries.detail(2))
    const stop = observe(things.queries.list(listQuery))
    calls.length = 0

    await mutate(things.mutations.remove(1), undefined)

    expect(calls).toEqual(['DELETE /things/1', 'GET /things?page=1'])
    expect(queryClient.getQueryData(things.queries.list(listQuery).queryKey)?.items).toEqual([{ id: 2, name: 'Second' }])
    expect(isInvalidated(things.keys.detail(2))).toBe(true)
    stop()
  })

  it('cancels a fetch of the deleted record that is still in flight', async () => {
    const slowGet = deferred<Thing>()
    stubApi((request) => (request.method === 'GET' && request.path === '/things/1' ? slowGet.promise : thingsApi(request)))
    queryClient.setQueryData(things.keys.detail(1), { id: 1, name: 'First' })
    const stop = observe(things.queries.detail(1))
    const refetch = queryClient.refetchQueries({ queryKey: things.keys.detail(1), exact: true })

    await mutate(things.mutations.remove(1), undefined)
    slowGet.reject(new Error('Would be the 404.'))
    await refetch

    const state = queryClient.getQueryState(things.keys.detail(1))
    expect(state?.fetchStatus).toBe('idle')
    expect(state?.status).toBe('success')
    stop()
  })

  it('leaves the cache alone when the delete fails', async () => {
    stubApi((request) => (request.method === 'DELETE' ? fail(503) : thingsApi(request)))
    await queryClient.query(things.queries.detail(1))

    await expect(mutate(things.mutations.remove(1), undefined)).rejects.toBeInstanceOf(ApiError)

    expect(isInvalidated(things.keys.detail(1))).toBe(false)
  })
})

describe('invalidate', () => {
  it('invalidates every query and refetches the ones on screen', async () => {
    const calls = stubApi(thingsApi)
    await queryClient.query(things.queries.list(listQuery))
    await queryClient.query(things.queries.detail(1))
    const stop = observe(things.queries.list(listQuery))
    calls.length = 0

    await things.invalidate(queryClient)

    expect(calls).toEqual(['GET /things?page=1'])
    expect(isInvalidated(things.keys.detail(1))).toBe(true)
    stop()
  })

  it('leaves the `except` record alone', async () => {
    stubApi(thingsApi)
    await queryClient.query(things.queries.detail(1))
    await queryClient.query(things.queries.detail(2))

    await things.invalidate(queryClient, { except: 1 })

    expect(isInvalidated(things.keys.detail(1))).toBe(false)
    expect(isInvalidated(things.keys.detail(2))).toBe(true)
  })
})
