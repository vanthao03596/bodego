import { QueryClient, queryOptions } from '@tanstack/react-query'
import { isNotFound, notFound } from '@tanstack/react-router'
import { beforeEach, describe, expect, it } from 'vitest'

import { deferQuery, loadQuery } from './route-loading'

const MINUTE = 60_000

let queryClient: QueryClient
/** What the next request answers with. */
let respond: () => Promise<string>
let requests: number

const greeting = queryOptions({
  queryKey: ['greeting'],
  queryFn: () => {
    requests++
    return respond()
  },
})

beforeEach(() => {
  // Same `staleTime` as the app's client in `src/router.tsx`.
  queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
  requests = 0
  respond = () => Promise.resolve('fresh')
})

describe('loadQuery', () => {
  it('fetches data that is not cached', async () => {
    await expect(loadQuery(queryClient, greeting)).resolves.toBe('fresh')
    expect(requests).toBe(1)
  })

  it('uses cached data without a request, however old it is', async () => {
    queryClient.setQueryData(greeting.queryKey, 'cached', { updatedAt: Date.now() - 10 * MINUTE })

    await expect(loadQuery(queryClient, greeting)).resolves.toBe('cached')
    expect(requests).toBe(0)
  })

  it('fetches data a write invalidated before resolving', async () => {
    queryClient.setQueryData(greeting.queryKey, 'cached')
    await queryClient.invalidateQueries()

    await expect(loadQuery(queryClient, greeting)).resolves.toBe('fresh')
    expect(requests).toBe(1)
    expect(queryClient.getQueryState(greeting.queryKey)?.isInvalidated).toBe(false)
  })

  it('falls back to the cached data when fetching invalidated data fails', async () => {
    queryClient.setQueryData(greeting.queryKey, 'cached')
    await queryClient.invalidateQueries()
    respond = () => Promise.reject(new Error('503'))

    await expect(loadQuery(queryClient, greeting)).resolves.toBe('cached')
    // Still out of date, so the next visit tries again.
    expect(queryClient.getQueryState(greeting.queryKey)?.isInvalidated).toBe(true)
    expect(requests).toBe(1)
  })

  it('applies `select` to the cached data it falls back to', async () => {
    queryClient.setQueryData(greeting.queryKey, 'cached')
    await queryClient.invalidateQueries()
    respond = () => Promise.reject(new Error('503'))

    const length = await loadQuery(queryClient, { ...greeting, select: (value: string) => value.length })
    expect(length).toBe(6)
  })

  it('does not fall back for a record that no longer exists', async () => {
    queryClient.setQueryData(greeting.queryKey, 'cached')
    await queryClient.invalidateQueries()
    respond = () => Promise.reject(notFound())

    const error: unknown = await loadQuery(queryClient, greeting).catch((caught: unknown) => caught)
    expect(isNotFound(error)).toBe(true)
  })

  it('rejects when the fetch fails and nothing is cached', async () => {
    respond = () => Promise.reject(new Error('503'))

    await expect(loadQuery(queryClient, greeting)).rejects.toThrow('503')
    // Loaders don't retry: a failed route shows its error panel right away.
    expect(requests).toBe(1)
  })
})

describe('deferQuery', () => {
  it('starts the request without waiting for it', async () => {
    deferQuery(queryClient, greeting)

    expect(requests).toBe(1)
    expect(queryClient.getQueryData(greeting.queryKey)).toBeUndefined()
    await expect.poll(() => queryClient.getQueryData(greeting.queryKey)).toBe('fresh')
  })

  it('leaves fresh cached data alone', () => {
    queryClient.setQueryData(greeting.queryKey, 'cached')

    deferQuery(queryClient, greeting)

    expect(requests).toBe(0)
    expect(queryClient.getQueryData(greeting.queryKey)).toBe('cached')
  })

  it('drops invalidated data, so its component shows a loading state instead', async () => {
    queryClient.setQueryData(greeting.queryKey, 'cached')
    await queryClient.invalidateQueries()

    deferQuery(queryClient, greeting)

    expect(queryClient.getQueryData(greeting.queryKey)).toBeUndefined()
    expect(requests).toBe(1)
    await expect.poll(() => queryClient.getQueryData(greeting.queryKey)).toBe('fresh')
  })

  it('swallows a failure, which the component reports itself', async () => {
    respond = () => Promise.reject(new Error('503'))

    deferQuery(queryClient, greeting)

    await expect.poll(() => queryClient.getQueryState(greeting.queryKey)?.status).toBe('error')
  })
})
