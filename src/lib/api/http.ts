import { z } from 'zod'

import { env } from '../../config/env'
import { session } from '../auth/session'
import { ApiError } from './errors'
import type { QueryParams } from './types'

/*
 * The one place that talks to the backend. Every response is validated with a
 * Zod schema, so components only see data of the type they declare. The
 * conventions (auth header, error body, query encoding) live here; change them
 * to match your API.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface RequestOptions {
  query?: QueryParams
  body?: unknown
  signal?: AbortSignal
  headers?: Record<string, string>
  /** Sends no auth header and skips the 401 handling, e.g. for the login call. */
  public?: boolean
}

type BodylessOptions = Omit<RequestOptions, 'body'>

/** A request after the client applied its defaults. The mock API receives exactly this. */
export interface TransportRequest {
  method: HttpMethod
  path: string
  query: URLSearchParams
  body: unknown
  headers: Headers
  signal?: AbortSignal
}

export type Transport = (request: TransportRequest) => Promise<unknown>

let unauthorizedHandler: (() => void) | undefined

/** Runs whenever an authenticated request comes back 401. Set in `src/router.tsx`. */
export function onUnauthorized(handler: () => void) {
  unauthorizedHandler = handler
}

const errorBodySchema = z.object({
  message: z.string().optional(),
  fieldErrors: z.record(z.string(), z.string()).optional(),
})

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return undefined
  try {
    const data: unknown = JSON.parse(text)
    return data
  } catch {
    return text
  }
}

const fetchTransport: Transport = async ({ method, path, query, body, headers, signal }) => {
  const search = query.toString()
  headers.set('Accept', 'application/json')
  if (body !== undefined) headers.set('Content-Type', 'application/json')

  let response: Response
  try {
    response = await fetch(`${env.apiUrl}${path}${search ? `?${search}` : ''}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0)
  }

  const data = await readBody(response)
  if (response.ok) return data

  // Error bodies are expected to look like `{ message, fieldErrors }`.
  const parsed = errorBodySchema.safeParse(data)
  const details = parsed.success ? parsed.data : {}
  throw new ApiError(
    details.message ?? `Request failed with status ${response.status}.`,
    response.status,
    details.fieldErrors,
  )
}

let mockTransport: Promise<Transport> | undefined

function getTransport(): Promise<Transport> {
  if (!env.useMockApi) return Promise.resolve(fetchTransport)
  // Loaded on demand, so a build that talks to a real API never downloads the mock data.
  mockTransport ??= import('../../mocks').then((module) => module.mockTransport)
  return mockTransport
}

function isList(value: QueryParams[string]): value is ReadonlyArray<string | number> {
  return Array.isArray(value)
}

function toSearchParams(query: QueryParams = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (isList(value)) {
      for (const item of value) params.append(key, String(item))
    } else if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value))
    }
  }
  return params
}

async function send(method: HttpMethod, path: string, options: RequestOptions = {}) {
  const headers = new Headers(options.headers)
  const token = session.get()?.token
  if (token && !options.public) headers.set('Authorization', `Bearer ${token}`)

  try {
    const transport = await getTransport()
    return await transport({
      method,
      path,
      query: toSearchParams(options.query),
      body: options.body,
      headers,
      signal: options.signal,
    })
  } catch (error) {
    // A late 401 for a token that was replaced since (another tab signed in, say)
    // says nothing about the current session.
    const rejected = error instanceof ApiError && error.status === 401 && !options.public
    if (rejected && session.get()?.token === token) unauthorizedHandler?.()
    throw error
  }
}

/** Sends a request and validates the response body with `schema`. */
export async function request<T>(
  method: HttpMethod,
  path: string,
  schema: z.ZodType<T>,
  options?: RequestOptions,
): Promise<T> {
  const data = await send(method, path, options)
  const result = schema.safeParse(data)
  if (result.success) return result.data
  // The backend and the schema disagree. Fail here, with the details in the
  // console, rather than somewhere deep in a component.
  console.error(`Unexpected response from ${method} ${path}:\n${z.prettifyError(result.error)}`)
  throw new ApiError(`The server sent an unexpected response (${method} ${path}).`, 0)
}

export const http = {
  get: <T>(path: string, schema: z.ZodType<T>, options?: BodylessOptions) =>
    request('GET', path, schema, options),
  post: <T>(path: string, schema: z.ZodType<T>, options?: RequestOptions) =>
    request('POST', path, schema, options),
  put: <T>(path: string, schema: z.ZodType<T>, options?: RequestOptions) =>
    request('PUT', path, schema, options),
  patch: <T>(path: string, schema: z.ZodType<T>, options?: RequestOptions) =>
    request('PATCH', path, schema, options),
  /** Resolves with nothing; any body the server sends back is ignored. */
  delete: async (path: string, options?: BodylessOptions): Promise<void> => {
    await send('DELETE', path, options)
  },
}
