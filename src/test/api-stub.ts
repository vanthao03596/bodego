import { vi } from 'vitest'

export interface StubRequest {
  method: string
  /** Path and query string, e.g. `/things?page=2`. */
  url: string
  path: string
  query: URLSearchParams
  body: unknown
}

type StubHandler = (request: StubRequest) => unknown

/** An error response: `fail(404)`, or `fail(409, { fieldErrors: { email: 'Taken' } })`. */
export function fail(status: number, body: { message?: string; fieldErrors?: Record<string, string> } = {}) {
  return Response.json(body, { status })
}

/** A promise settled from outside, to control when a request answers. */
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

/**
 * Replaces `fetch` for one test. `handler` returns the response body (a value,
 * a promise of one, or `fail(...)`); `undefined` answers 204. The returned
 * `calls` lists every request made, as `"GET /things?page=2"`.
 */
export function stubApi(handler: StubHandler) {
  const calls: Array<string> = []

  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const target = new URL(input instanceof Request ? input.url : String(input))
    const method = init?.method ?? 'GET'
    const url = `${target.pathname}${target.search}`
    calls.push(`${method} ${url}`)

    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    const signal = init?.signal ?? undefined
    // Like the real `fetch`, a request aborted while it waits rejects.
    const aborted = new Promise<never>((_, reject) => {
      if (signal?.aborted) reject(signal.reason)
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    const result = await Promise.race([
      Promise.resolve(handler({ method, url, path: target.pathname, query: target.searchParams, body })),
      aborted,
    ])

    if (result instanceof Response) return result
    if (result === undefined) return new Response(null, { status: 204 })
    return Response.json(result)
  })

  return calls
}
