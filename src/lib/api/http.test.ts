import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { http } from './http'

afterEach(() => vi.unstubAllGlobals())

/** Answers with the start of a body, and hands over the rest of the stream. */
function answerPartly(status = 200) {
  let stream!: ReadableStreamDefaultController
  const body = new ReadableStream({
    start(controller) {
      stream = controller
      controller.enqueue(new TextEncoder().encode('{"items":['))
    },
  })
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(body, { status })))
  return stream
}

it.each([200, 500])(
  'says that there is no connection when an answer (%i) is cut off halfway',
  async (status) => {
    const stream = answerPartly(status)
    const answer = http.get('/orders', z.unknown())
    stream.error(new TypeError('Failed to fetch'))
    await expect(answer).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      message: 'Không kết nối được với máy chủ. Kiểm tra mạng rồi thử lại.',
    })
  },
)

it('rejects as aborted when the request is aborted during the answer', async () => {
  const stream = answerPartly()
  const abort = new AbortController()
  const answer = http.get('/orders', z.unknown(), { signal: abort.signal })
  abort.abort()
  stream.error(abort.signal.reason)
  await expect(answer).rejects.toBe(abort.signal.reason)
})
