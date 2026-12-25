import { z } from 'zod'

import { appConfig } from '../../config/app'

/*
 * The signed-in session. It lives outside React so route guards (`beforeLoad`)
 * and the HTTP client read it synchronously; components subscribe through
 * `useSessionUser` in `auth.ts`.
 *
 * The token is kept in localStorage, which any script on the page can read.
 * If your backend can issue an httpOnly session cookie instead, prefer that:
 * drop the token here and send requests with `credentials: 'include'`.
 */

export const sessionSchema = z.object({
  token: z.string().min(1),
  user: z.object({
    id: z.union([z.string(), z.number()]),
    name: z.string().min(1),
    email: z.string(),
  }),
})

export type Session = z.infer<typeof sessionSchema>
export type SessionUser = Session['user']

const STORAGE_KEY = `${appConfig.storagePrefix}.session`

function read(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = sessionSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

let current = read()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

// Signing in or out in another tab applies here too. Without this, a tab would
// keep sending the token it started with, even after someone else signed in.
// Browsers only fire `storage` in the tabs that didn't make the change; `key` is
// null when the whole storage was cleared.
window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY && event.key !== null) return
  current = read()
  emit()
})

export const session = {
  get: (): Session | null => current,
  set(next: Session | null) {
    current = next
    try {
      if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      else localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Without storage the session simply won't survive a reload.
    }
    emit()
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}
