import { z } from 'zod'

import { appConfig } from '../../config/app'
import { languages } from '../text'
import type { Permission } from './permissions'

/*
 * Who is signed in. The session itself is an httpOnly cookie, which no script
 * can read; this only holds what `GET /v1/me` said about it. It lives outside
 * React so route guards (`beforeLoad`) and the HTTP client read it
 * synchronously; components subscribe through `useSessionUser` in `auth.ts`.
 */

export const sessionUserSchema = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  email: z.string(),
  /** The name of their role. */
  role: z.string(),
  /** May manage staff and roles. */
  admin: z.boolean(),
  permissions: z.array(z.string()),
  /** What they read the panel in: the shop's language until they choose. */
  language: z.enum(languages),
})
export type SessionUser = z.infer<typeof sessionUserSchema>

/** 'admin' is for managing staff and roles, which no permission gives. */
export const allows = (user: SessionUser | null, needs: Permission | 'admin') =>
  user !== null && (needs === 'admin' ? user.admin : user.permissions.includes(needs))

/** Holds the id of the signed-in user, only to tell other tabs that it changed. */
export const SESSION_KEY = `${appConfig.storagePrefix}.user`

let current: SessionUser | null = null
const listeners = new Set<() => void>()

export const session = {
  get: () => current,
  set(next: SessionUser | null) {
    current = next
    try {
      const id = next && String(next.id)
      if (localStorage.getItem(SESSION_KEY) !== id) {
        if (id) localStorage.setItem(SESSION_KEY, id)
        else localStorage.removeItem(SESSION_KEY)
      }
    } catch {
      // Without storage, other tabs find out at their next request.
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
