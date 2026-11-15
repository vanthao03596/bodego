import { ApiError } from '../lib/api/errors'
import type { HttpMethod, Transport } from '../lib/api/http'
import { simulateNetwork } from './network'

export interface MockRequest {
  /** Values of `:name` segments in the route path. */
  params: Readonly<Record<string, string>>
  query: URLSearchParams
  body: unknown
  headers: Headers
}

export interface MockRoute {
  method: HttpMethod
  /** Like `/users/:id`. The first route that matches handles the request. */
  path: string
  /** Public routes answer without an `Authorization` header. */
  public: boolean
  /** Returns the response body, or throws an `ApiError` for an error response. */
  handler: (request: MockRequest) => unknown
}

export function route(
  method: HttpMethod,
  path: string,
  handler: MockRoute['handler'],
  options: { public?: boolean } = {},
): MockRoute {
  return { method, path, handler, public: options.public ?? false }
}

const segmentsOf = (path: string) => path.split('/').filter(Boolean)

function match(pattern: ReadonlyArray<string>, actual: ReadonlyArray<string>) {
  if (pattern.length !== actual.length) return null
  const params: Record<string, string> = {}
  for (let index = 0; index < pattern.length; index++) {
    const segment = pattern[index]
    if (segment.startsWith(':')) params[segment.slice(1)] = decodeURIComponent(actual[index])
    else if (segment !== actual[index]) return null
  }
  return params
}

/** A JSON round trip, like a real network boundary: nobody holds a reference into the store. */
function overTheWire(value: unknown): unknown {
  if (value === undefined) return undefined
  const copy: unknown = JSON.parse(JSON.stringify(value))
  return copy
}

/** Answers requests from `routes` in memory, with the simulated latency and failures. */
export function createMockTransport(routes: ReadonlyArray<MockRoute>): Transport {
  const table = routes.map((entry) => ({ ...entry, segments: segmentsOf(entry.path) }))

  return async ({ method, path, query, body, headers, signal }) => {
    await simulateNetwork(signal)
    const segments = segmentsOf(path)

    for (const entry of table) {
      if (entry.method !== method) continue
      const params = match(entry.segments, segments)
      if (!params) continue
      if (!entry.public && !headers.has('Authorization')) {
        throw new ApiError('Your session has ended. Sign in again.', 401)
      }
      return overTheWire(entry.handler({ params, query, body: overTheWire(body), headers }))
    }

    throw new ApiError(`The mock API has no handler for ${method} ${path}.`, 404)
  }
}
