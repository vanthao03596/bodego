import { expect, test, vi } from 'vitest'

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

test.each<[string, ListInput]>([
  ['/products?pageSize=8', { pageSize: 8 }],
  [
    '/products?category=ao-thun&sort=popular&pageSize=24',
    { category: 'ao-thun', values: [], sort: 'popular', pageSize: 24 },
  ],
])('visitors share %s', async (path, data) => {
  await getProducts({ data })
  expect(shared).toHaveBeenLastCalledWith(path, expect.anything())
  expect(api).not.toHaveBeenCalled()
})

test.each<[string, ListInput]>([
  ['/products?q=%C3%A1o&pageSize=24', { q: 'áo', pageSize: 24 }],
  ['/products?values=Size%3AM', { values: ['Size:M'] }],
  ['/products?pageSize=48', { pageSize: 48 }],
])('nobody shares %s', async (path, data) => {
  shared.mockClear()
  await getProducts({ data })
  expect(api).toHaveBeenLastCalledWith(path, expect.anything())
  expect(shared).not.toHaveBeenCalled()
})
