import { z } from 'zod'

import { appConfig } from '../config/app'
import { ApiError } from '../lib/api/errors'

/*
 * Latency and failure injection for the mock API, so pending and error states
 * can be seen without a backend. Kept in localStorage (not the URL) because
 * it's a developer tool, not part of any view someone would share.
 */

const settingsSchema = z.object({
  latency: z.number().int().min(0).max(10_000),
  failureRate: z.number().min(0).max(1),
})

export type NetworkSettings = z.infer<typeof settingsSchema>

const STORAGE_KEY = `${appConfig.storagePrefix}.mock-network`
const defaults: NetworkSettings = { latency: 400, failureRate: 0 }

function read(): NetworkSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaults
    const parsed = settingsSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : defaults
  } catch {
    return defaults
  }
}

let settings = read()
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
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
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

/** Waits the simulated latency (with some jitter), then fails as often as configured. */
export async function simulateNetwork(signal?: AbortSignal) {
  const { latency, failureRate } = settings
  await wait(latency * (0.75 + Math.random() * 0.5), signal)
  if (Math.random() < failureRate) {
    throw new ApiError('The server did not respond (simulated 503).', 503)
  }
}
