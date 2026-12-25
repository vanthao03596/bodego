import { QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'

import { loadQuery } from './route-loading'

function setup() {
  const queryClient = new QueryClient()
  const queryFn = vi.fn<() => Promise<string>>(async () => 'fresh')
  return { queryClient, queryFn, options: { queryKey: ['thing'], queryFn } }
}

describe('loadQuery', () => {
  it('fetches missing data', async () => {
    const { queryClient, options } = setup()
    expect(await loadQuery(queryClient, options)).toBe('fresh')
  })

  it('returns cached data however old, without fetching', async () => {
    const { queryClient, queryFn, options } = setup()
    queryClient.setQueryData(['thing'], 'cached', { updatedAt: 1 })
    expect(await loadQuery(queryClient, options)).toBe('cached')
    expect(queryFn).not.toHaveBeenCalled()
  })

  it('fetches data a write invalidated', async () => {
    const { queryClient, options } = setup()
    queryClient.setQueryData(['thing'], 'cached')
    await queryClient.invalidateQueries()
    expect(await loadQuery(queryClient, options)).toBe('fresh')
  })

  it('falls back to the cached data when that fetch fails', async () => {
    const { queryClient, queryFn, options } = setup()
    queryClient.setQueryData(['thing'], 'cached')
    await queryClient.invalidateQueries()
    queryFn.mockRejectedValue(new Error('offline'))
    expect(await loadQuery(queryClient, options)).toBe('cached')
  })

  it('does not fall back for a record that no longer exists', async () => {
    const { queryClient, queryFn, options } = setup()
    queryClient.setQueryData(['thing'], 'cached')
    await queryClient.invalidateQueries()
    const gone = notFound()
    queryFn.mockRejectedValue(gone)
    await expect(loadQuery(queryClient, options)).rejects.toBe(gone)
  })
})
