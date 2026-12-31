import { beforeEach, expect, test, vi } from 'vitest'

import type { ListInput } from './products.functions'

const { api, shared } = vi.hoisted(() => {
  const ask = () => vi.fn<(path: string, schema: unknown) => void>()
  return { api: ask(), shared: ask() }
})
vi.mock('../server/api.server', () => ({ api, orNotFound: (answer: unknown) => answer }))
vi.mock('../server/shared.server', () => ({ shared }))
// Without the build, a server function is just its handler.
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({ validator: () => ({ handler: (run: unknown) => run }) }),
}))

const { getProducts } = await import('./products.functions')

const asked = (one: typeof api) => one.mock.calls.map(([path]) => path)

beforeEach(() => {
  vi.clearAllMocks()
})

test.each<[string, string, ListInput]>([
  ['/products?pageSize=8&noFacets=true', '/facets?', { pageSize: 8 }],
  [
    '/products?category=ao-thun&sort=popular&pageSize=24&noFacets=true',
    '/facets?category=ao-thun',
    { category: 'ao-thun', values: [], sort: 'popular', pageSize: 24 },
  ],
])('visitors share %s', async (products, facets, data) => {
  await getProducts({ data })
  expect(asked(shared)).toEqual([products, facets])
  expect(api).not.toHaveBeenCalled()
})

test.each<[string, ListInput]>([
  ['/products?values=Size%3AM&noFacets=true', { values: ['Size:M'] }],
  ['/products?pageSize=48&noFacets=true', { pageSize: 48 }],
])('nobody shares %s, but what it can be filtered by', async (products, data) => {
  await getProducts({ data })
  expect(asked(api)).toEqual([products])
  expect(asked(shared)).toEqual(['/facets?'])
})

test('nobody shares a search', async () => {
  await getProducts({ data: { q: 'áo', pageSize: 24 } })
  expect(asked(api)).toEqual(['/products?q=%C3%A1o&pageSize=24&noFacets=true', '/facets?q=%C3%A1o'])
  expect(shared).not.toHaveBeenCalled()
})
