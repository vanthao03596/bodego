import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { z } from 'zod'

const schema = z.object({ title: z.string(), tags: z.array(z.string()) })
const tee = { title: 'Áo thun', tags: ['mới'] }
const answer = (body: unknown, status = 200) => Response.json(body, { status })

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
let shared: typeof import('./shared.server').shared

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', fetched.mockReset())
  fetched.mockImplementation(async () => answer(tee))
  // Nothing kept from the test before.
  vi.resetModules()
  ;({ shared } = await import('./shared.server'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('visitors at the same time share one request', async () => {
  const all = await Promise.all(Array.from({ length: 50 }, () => shared('/products/ao', schema)))
  expect(all).toEqual(Array.from({ length: 50 }, () => tee))
  expect(fetched).toHaveBeenCalledTimes(1)
})

test('asks again after 10 seconds, counted from the question', async () => {
  fetched.mockImplementationOnce(async () => {
    await vi.advanceTimersByTimeAsync(4_000)
    return answer(tee)
  })
  await shared('/products/ao', schema)
  await vi.advanceTimersByTimeAsync(5_999)
  await shared('/products/ao', schema)
  expect(fetched).toHaveBeenCalledTimes(1)
  fetched.mockImplementationOnce(async () => answer({ ...tee, title: 'Hết hàng' }))
  await vi.advanceTimersByTimeAsync(1)
  expect((await shared('/products/ao', schema)).title).toBe('Hết hàng')
  expect(fetched).toHaveBeenCalledTimes(2)
})

test('an error goes to everybody waiting and is not kept', async () => {
  fetched.mockImplementationOnce(async () => answer({ detail: 'Không tìm thấy.' }, 404))
  const all = await Promise.allSettled([1, 2, 3].map(() => shared('/products/ao', schema)))
  for (const one of all) {
    expect(one).toMatchObject({ status: 'rejected', reason: { status: 404 } })
  }
  expect(fetched).toHaveBeenCalledTimes(1)
  expect(await shared('/products/ao', schema)).toEqual(tee)
})

test('neither is a lost connection, or an answer of the wrong shape', async () => {
  fetched.mockRejectedValueOnce(new TypeError('fetch failed'))
  await expect(shared('/shop', schema)).rejects.toThrow('fetch failed')
  fetched.mockImplementationOnce(async () => answer({ title: 1 }))
  await expect(shared('/shop', schema)).rejects.toThrow(z.ZodError)
  expect(await shared('/shop', schema)).toEqual(tee)
})

test('what one visitor does to an answer, nobody else sees', async () => {
  const [mine, theirs] = await Promise.all([shared('/shop', schema), shared('/shop', schema)])
  mine.tags.push('của tôi')
  expect(theirs).toEqual(tee)
  expect(await shared('/shop', schema)).toEqual(tee)
})

test('sends nothing about the visitor', async () => {
  await shared('/shop', schema)
  expect(fetched.mock.lastCall?.[1]).toMatchObject({ method: 'GET', headers: {}, body: undefined })
})

test('keeps 500 answers and lets go of the oldest', async () => {
  for (let i = 0; i <= 500; i++) await shared(`/products/${i}`, schema)
  expect(fetched).toHaveBeenCalledTimes(501)
  await shared('/products/1', schema)
  await shared('/products/500', schema)
  expect(fetched).toHaveBeenCalledTimes(501)
  await shared('/products/0', schema)
  expect(fetched).toHaveBeenCalledTimes(502)
})

test('errors do not push out answers', async () => {
  await shared('/shop', schema)
  fetched.mockImplementation(async () => answer({}, 404))
  for (let i = 0; i < 600; i++) await shared(`/products/${i}`, schema).catch(() => {})
  await shared('/shop', schema)
  expect(fetched).toHaveBeenCalledTimes(601)
})

test('a huge answer is shared by who is waiting, but not kept', async () => {
  fetched.mockImplementation(async () => answer({ ...tee, title: 'a'.repeat(50_000) }))
  await Promise.all([shared('/products/ao', schema), shared('/products/ao', schema)])
  expect(fetched).toHaveBeenCalledTimes(1)
  await shared('/products/ao', schema)
  expect(fetched).toHaveBeenCalledTimes(2)
  // Everybody opens the home page, so that one is worth its place.
  await shared('/home', schema)
  await shared('/home', schema)
  expect(fetched).toHaveBeenCalledTimes(3)
})
