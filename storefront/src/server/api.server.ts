import { notFound } from '@tanstack/react-router'
import { getRequestHeader } from '@tanstack/react-start/server'
import { z } from 'zod'

import type { Result } from '../lib/shop'
import { m } from '../paraglide/messages'
import { getLocale } from '../paraglide/runtime'
import { apiUrl } from './env.server'

/** An answer other than 2xx from the Go API. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string,
  ) {
    super(message)
  }
}

const problemSchema = z.object({
  detail: z.string().optional(),
  errors: z.array(z.object({ location: z.string().optional() })).optional(),
})

interface Request {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Passes on who is asking, for what the API limits by visitor. */
  visitor?: boolean
}

/** Calls the Go API. `path` starts after `/v1/store`. */
export async function api<T>(
  path: string,
  schema: z.ZodType<T>,
  { method = 'GET', body, visitor }: Request = {},
): Promise<T> {
  const address = visitor && getRequestHeader('x-forwarded-for')
  const response = await fetch(`${apiUrl()}/v1/store${path}`, {
    method,
    headers: {
      // Its refusals are in the language of the page.
      'accept-language': getLocale(),
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...(address && { 'x-forwarded-for': address }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    const problem = problemSchema.safeParse(await response.json().catch(() => null)).data
    throw new ApiError(
      response.status,
      problem?.detail || m.trouble(),
      problem?.errors?.[0]?.location?.replace(/^body\.(details\.)?/, ''),
    )
  }
  return schema.parse(await response.json())
}

export const isMissing = (error: unknown) => error instanceof ApiError && error.status === 404

/** For pages: what doesn't exist shows the "not found" page. */
export async function orNotFound<T>(request: Promise<T>): Promise<T> {
  try {
    return await request
  } catch (error) {
    if (isMissing(error)) throw notFound()
    throw error
  }
}

/** For actions: what the customer can fix comes back as a result, not as an error. */
export async function attempt<T>(request: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await request() }
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      return { ok: false, status: error.status, message: error.message, field: error.field }
    }
    console.error(error)
    return { ok: false, status: 503, message: m.trouble() }
  }
}
