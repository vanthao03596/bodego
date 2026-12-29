import { z } from 'zod'

import { session } from '../auth/session'
import { ApiError } from './errors'
import type { QueryParams } from './types'
import { t } from '../text'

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
  if (status === 401) return t('Phiên đăng nhập đã hết. Hãy đăng nhập lại.')
  if (status === 403) return t('Bạn không có quyền làm việc này.')
  if (status === 404) return t('Không tìm thấy.')
  if (status === 429) return t('Có quá nhiều yêu cầu. Chờ một chút rồi thử lại.')
  if (status === 504) return t('Máy chủ phản hồi quá lâu. Hãy thử lại.')
  if (status >= 500) return t('Máy chủ gặp lỗi. Hãy thử lại sau ít phút.')
  return t('Yêu cầu thất bại (mã {status}).', { status })
}

function toApiError(data: unknown, status: number) {
  const parsed = problemSchema.safeParse(data)
  const { detail, errors } = parsed.success ? parsed.data : {}
  const fieldErrors: Record<string, string> = {}
  for (const { location, message } of errors ?? []) {
    const field = /^body\.(\w+)/.exec(location)?.[1]
    if (field) fieldErrors[field] ??= message
  }
  // The API's own checks come with one general message for all fields.
  const general = detail === 'validation failed' ? undefined : detail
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
    const data: unknown = JSON.parse(text)
    return data
  } catch {
    return text
  }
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
  const { body, signal } = options
  const headers = new Headers({ Accept: 'application/json' })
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
    throw new ApiError(t('Không kết nối được với máy chủ. Kiểm tra mạng rồi thử lại.'), 0)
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
  throw new ApiError(t('Máy chủ trả về dữ liệu không đúng ({method} {path}).', { method, path }), 0)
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
