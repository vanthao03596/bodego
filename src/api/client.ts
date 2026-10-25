import { z } from 'zod'

/**
 * The API is an in-memory mock. Every call goes through `simulate`, which adds
 * latency and optional failures so pending and error boundaries can be seen.
 * The settings live in localStorage (not the URL) because they're a developer
 * tool, not part of any view someone would share.
 */

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const networkSettingsSchema = z.object({
  latency: z.number().int().min(0).max(10_000),
  failureRate: z.number().min(0).max(1),
})

export type NetworkSettings = z.infer<typeof networkSettingsSchema>

const STORAGE_KEY = 'acme-admin.network'
const defaultSettings: NetworkSettings = { latency: 400, failureRate: 0 }

function readSettings(): NetworkSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultSettings
    const parsed = networkSettingsSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : defaultSettings
  } catch {
    return defaultSettings
  }
}

let settings = readSettings()
const listeners = new Set<() => void>()

export const network = {
  getSettings: (): NetworkSettings => settings,
  setSettings(next: NetworkSettings) {
    settings = next
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage can be unavailable (private mode); the setting still applies for this session.
    }
    listeners.forEach((listener) => listener())
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

export interface RequestOptions {
  signal?: AbortSignal
  /** Added on top of the simulated latency, for endpoints that are slow on purpose. */
  extraLatency?: number
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function simulate<T>(
  handler: () => T,
  { signal, extraLatency = 0 }: RequestOptions = {},
): Promise<T> {
  const { latency, failureRate } = settings
  const jitter = 0.75 + Math.random() * 0.5
  await wait(latency * jitter + extraLatency, signal)

  if (Math.random() < failureRate) {
    throw new ApiError('The server did not respond (simulated 503).', 503)
  }

  // Hand out copies, like a real network boundary would, so callers can't mutate the store.
  return structuredClone(handler())
}
