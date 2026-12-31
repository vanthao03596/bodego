import { z } from 'zod'

import { session } from '../auth/session'
import { ApiError } from './errors'
import type { QueryParams } from './types'
import { m } from '../text'
import type { Language } from '../text'

/*
 * The one place that talks to the backend. Every response is validated with a
 * Zod schema, so components only see data of the type they declare. The
 * session is an httpOnly cookie that the browser sends by itself, which is why
 * the API has to be on the same origin (the dev server proxies it).
 */

const API_URL = '/v1'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface RequestOptions {
  query?: QueryParams
  /** Sent as JSON, except for a file (`Blob`), which goes as it is. */
  body?: unknown
  signal?: AbortSignal
  /** For what customers are told, in a language of theirs. */
  language?: Language
  /** Skips the 401 handling. For asking who is signed in, where 401 means nobody. */
  public?: boolean
}

type BodylessOptions = Omit<RequestOptions, 'body'>

let unauthorizedHandler: (() => void) | undefined

/** Runs whenever an authenticated request comes back 401. Set in `src/router.tsx`. */
export function onUnauthorized(handler: () => void) {
  unauthorizedHandler = handler
}

let forbiddenHandler: (() => void) | undefined

/** Runs whenever the API refuses what the person's role doesn't allow. Set in `src/router.tsx`. */
export function onForbidden(handler: () => void) {
  forbiddenHandler = handler
}

/** Errors follow RFC 9457. `location` points into the request: `body.variants[0].price`. */
const problemSchema = z.object({
  detail: z.string().optional(),
  errors: z
    .array(z.object({ message: z.string().default(''), location: z.string().default('') }))
    .nullish(),
})

/** For answers without a message of their own, such as a 500. */
function statusMessage(status: number) {
  if (status === 401) return m.your_session_has_ended()
  if (status === 403) return m.you_dont_have_permission()
  if (status === 404) return m.not_found()
  if (status === 429) return m.too_many_requests()
  if (status === 504) return m.server_took_too_long()
  if (status >= 500) return m.server_had_problem()
  return m.request_failed_code({ status })
}

function toApiError(data: unknown, status: number) {
  const parsed = problemSchema.safeParse(data)
  const { detail, errors } = parsed.success ? parsed.data : {}
  const fieldErrors: Record<string, string> = {}
  for (const { location, message } of errors ?? []) {
    const field = /^body\.(\w+)/.exec(location)?.[1]
    if (field) fieldErrors[field] ??= message
  }
  // The API's own checks come with one general message for all fields, and its 401 is for programs.
  const general = detail === 'validation failed' || status === 401 ? undefined : detail
  const [first] = Object.entries(fieldErrors)
  return new ApiError(
    general ??
      (first && `${first[0]}: ${first[1]}`) ??
      statusMessage(status),
    status,
    fieldErrors,
  )
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function toSearchParams(query: QueryParams = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item))
    } else if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value))
    }
  }
  return params
}

async function send(method: HttpMethod, path: string, options: RequestOptions = {}) {
  const { body, signal, language } = options
  const headers = new Headers({ Accept: 'application/json' })
  if (language) headers.set('Accept-Language', language)
  const isFile = body instanceof Blob
  if (isFile) headers.set('Content-Type', 'application/octet-stream')
  else if (body !== undefined) headers.set('Content-Type', 'application/json')
  const search = toSearchParams(options.query).toString()
  const userId = session.get()?.id

  let response: Response
  let data: unknown
  try {
    response = await fetch(`${API_URL}${path}${search ? `?${search}` : ''}`, {
      method,
      headers,
      body: isFile ? body : JSON.stringify(body),
      signal,
    })
    // Inside the try: the connection can also be lost halfway through the answer.
    data = await readBody(response)
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw new ApiError(m.couldnt_reach_server(), 0)
  }

  if (response.ok) return data
  // A late 401 for a user who was replaced since (another tab signed in, say)
  // says nothing about the current session.
  if (response.status === 401 && !options.public && session.get()?.id === userId) {
    unauthorizedHandler?.()
  }
  if (response.status === 403) forbiddenHandler?.()
  throw toApiError(data, response.status)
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
  throw new ApiError(m.server_sent_something_unexpected({ method, path }), 0)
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
