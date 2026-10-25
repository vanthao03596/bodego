import { useSyncExternalStore } from 'react'
import { z } from 'zod'

/**
 * A deliberately small session store. It lives outside React so route guards
 * (`beforeLoad`) read the current value synchronously from router context,
 * while components subscribe through `useSessionUser`.
 */

const sessionSchema = z.object({ name: z.string().min(1), email: z.string() })
export type SessionUser = z.infer<typeof sessionSchema>

const STORAGE_KEY = 'acme-admin.session'

function readSession(): SessionUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = sessionSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

let user = readSession()
const listeners = new Set<() => void>()

function setUser(next: SessionUser | null) {
  user = next
  try {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Without storage the session simply won't survive a reload.
  }
  listeners.forEach((listener) => listener())
}

export const auth = {
  getUser: () => user,
  isAuthenticated: () => user !== null,
  async login(name: string) {
    await new Promise((resolve) => setTimeout(resolve, 400))
    const handle = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '.')
    setUser({ name: name.trim(), email: `${handle}@acme.test` })
  },
  logout() {
    setUser(null)
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

export type Auth = typeof auth

export function useSessionUser() {
  return useSyncExternalStore(auth.subscribe, auth.getUser)
}
