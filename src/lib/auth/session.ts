import { z } from 'zod'

import { storagePrefix } from '../../config/storage'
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
  /** May manage staff and roles. */
  admin: z.boolean(),
  permissions: z.array(z.string()),
  /** What they read the panel in: the shop's language until they choose. */
  language: z.enum(languages),
})
export type SessionUser = z.infer<typeof sessionUserSchema>

/**
 * 'admin' is for managing staff and roles, which no permission gives. Of several permissions, any one
 * is enough.
 */
export type Needs = Permission | 'admin' | ReadonlyArray<Permission>
export const allows = (user: SessionUser | null, needs: Needs) =>
  user !== null &&
  (needs === 'admin'
    ? user.admin
    : [needs].flat().some((permission) => user.permissions.includes(permission)))

/** Holds the id of the signed-in user, only to tell other tabs that it changed. */
export const SESSION_KEY = `${storagePrefix}.user`
/** It holds this after someone signed out themselves, which leaves nothing on screen anywhere. */
export const SIGNED_OUT = 'signed-out'

let current: SessionUser | null = null
let ended = false
/** How many parts of the page have something that isn't saved. */
let held = 0
const listeners = new Set<() => void>()

/** Tells the other tabs, and everything that listens in this one. */
function tell(id: string | null) {
  try {
    if (localStorage.getItem(SESSION_KEY) !== id) {
      if (id) localStorage.setItem(SESSION_KEY, id)
      else localStorage.removeItem(SESSION_KEY)
    }
  } catch {
    // Without storage, other tabs find out at their next request.
  }
  listeners.forEach((listener) => listener())
}

export const session = {
  get: () => current,
  set(next: SessionUser | null, told = next && String(next.id)) {
    current = next
    ended = false
    tell(told)
  },
  /** It's over. Whoever has unsaved work on the page keeps it there until they are signed in again. */
  end() {
    if (!current || held === 0) return session.set(null)
    ended = true
    tell(null)
  },
  hasEnded: () => ended,
  /** Something isn't saved, until the function that it returns is called. */
  hold() {
    held++
    return () => {
      held--
      if (ended && held === 0) session.set(null)
    }
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}
