import type { z } from 'zod'

import { getLocale } from '../paraglide/runtime'
import { api } from './api.server'

/**
 * How long visitors share an answer, in milliseconds. It's also how late a new price, or a product
 * that sold out, shows up on the website. The cart and the order are never late.
 */
const keepFor = 10_000
/**
 * At most this many answers of at most this many characters: 50 MB, and usually far less. The home
 * page and the shop's own can be longer, because there are only so many, and everybody opens them.
 */
const keepMost = 500
const keepLength = 50_000

/** What is the same for every visitor. A cart or an order doesn't fit here. */
type PublicPath =
  | '/shop'
  | '/home'
  | '/panel'
  | '/address-form'
  | `/pages/${string}`
  | `/products/${string}`
  | `/products?${string}`
  | `/facets?${string}`

/** By language and path. As text, so that every visitor gets a copy of their own. The oldest comes first. */
const kept = new Map<string, { text: string; until: number }>()
const underway = new Map<string, Promise<string>>()

/**
 * Like `api`, but visitors who ask for the same thing within a few seconds share one answer. An
 * error goes to everybody who is waiting for it, and isn't kept.
 */
export async function shared<T>(path: PublicPath, schema: z.ZodType<T>): Promise<T> {
  const key = `${getLocale()} ${path}`
  const known = kept.get(key)
  if (known && known.until > performance.now()) return JSON.parse(known.text) as T
  let request = underway.get(key)
  if (!request) {
    request = ask(key, path, schema)
    underway.set(key, request)
  }
  return JSON.parse(await request) as T
}

async function ask(key: string, path: PublicPath, schema: z.ZodType) {
  // From before the question, so that a slow answer isn't kept for longer.
  const until = performance.now() + keepFor
  try {
    const text = JSON.stringify(await api(path, schema))
    const isOwn = path === '/home' || path.startsWith('/pages/')
    if (text.length <= keepLength || isOwn) keep(key, text, until)
    return text
  } finally {
    underway.delete(key)
  }
}

function keep(key: string, text: string, until: number) {
  kept.delete(key)
  for (const [oldest, { until: end }] of kept) {
    if (end > performance.now() && kept.size < keepMost) break
    kept.delete(oldest)
  }
  kept.set(key, { text, until })
}
