import { notFound } from '@tanstack/react-router'

/**
 * Path params arrive as strings. Anything that isn't a positive integer can't be
 * a numeric record id, so `/users/abc` renders the route's not-found boundary
 * instead of reaching the loader. For string ids (UUIDs, slugs), skip `params.parse`.
 */
export function parseIdParam(value: string): number {
  if (!/^[1-9]\d{0,14}$/.test(value)) throw notFound()
  return Number(value)
}

/**
 * The post-login `redirect` search param is user-controlled. Only same-origin
 * paths are honoured, so the login page can't be used to send people off-site.
 */
export function safeRedirectPath(value: string | undefined): string | undefined {
  if (!value || !value.startsWith('/')) return undefined
  if (value.startsWith('//') || value.startsWith('/\\')) return undefined
  if (value === '/login' || value.startsWith('/login?')) return undefined
  return value
}
