import { useEffect, useSyncExternalStore } from 'react'

import { ApiError } from '../api/errors'
import { http } from '../api/http'
import type { Permission } from './permissions'
import { SESSION_KEY, SIGNED_OUT, allows, session, sessionUserSchema } from './session'
import type { Needs } from './session'
import { m, readIn, startIn } from '../text'
import type { Language } from '../text'

let loading: Promise<void> | undefined

/** At the start of a page, which may still be in the language of someone else. */
async function loadUser() {
  await fetchUser()
  const user = session.get()
  if (user) await startIn(user.language)
}

async function fetchUser() {
  try {
    session.set(await http.get('/me', sessionUserSchema, { public: true }))
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
    session.end()
  }
}

/** Read by route guards through router context, and by components directly. */
export const auth = {
  getUser: session.get,
  isAuthenticated: () => session.get() !== null,
  /** Finds out who is signed in. Asks the API once; after that, `session` keeps up by itself. */
  load() {
    loading ??= loadUser().catch((error: unknown) => {
      loading = undefined // Try again next time.
      throw error
    })
    return loading
  },
  /** Leaves the app for the identity provider, which comes back to `redirect`. */
  loginUrl: (redirect: string) => `/auth/login?${new URLSearchParams({ redirect }).toString()}`,
  async logout() {
    let response: Response
    try {
      response = await fetch('/auth/logout', { method: 'POST' })
    } catch {
      throw new ApiError(m.couldnt_reach_server_so_youre(), 0)
    }
    if (!response.ok) throw new ApiError(m.couldnt_sign_out(), response.status)
    session.set(null, SIGNED_OUT)
  },
  /** Their own language, on every device. The page loads again in it. */
  async speak(language: Language) {
    await http.patch('/me', sessionUserSchema, { body: { language } })
    await readIn(language)
  },
  /** The API said the session is over. */
  expire: () => session.end(),
  hasExpired: session.hasEnded,
  /** Leaves the unsaved work that an ended session has kept on the page. */
  giveUp: () => session.set(null),
  /** Their role may have changed: the API refused something that the panel offered. */
  refresh: () => void fetchUser().catch(() => {}),
  subscribe: session.subscribe,
}

export type Auth = typeof auth

// Signing in or out in another tab changes the cookie of this one too. Browsers
// only fire `storage` in the tabs that didn't make the change; `key` is null
// when the whole storage was cleared.
window.addEventListener('storage', (event) => {
  if (event.key !== SESSION_KEY && event.key !== null) return
  if (event.newValue === SIGNED_OUT) {
    session.set(null, SIGNED_OUT)
    return
  }
  // If this fails, the next request finds out.
  fetchUser().catch(() => {})
})

export function useSessionUser() {
  return useSyncExternalStore(session.subscribe, auth.getUser)
}

export function useSessionExpired() {
  return useSyncExternalStore(session.subscribe, auth.hasExpired)
}

/** While `unsaved`, the page stays when the session ends, and asks to sign in again beside it. */
export function useKeptWork(unsaved: boolean) {
  useEffect(() => (unsaved ? session.hold() : undefined), [unsaved])
}

/** Tells what the signed-in person may do. The API checks it again. */
export function usePermissions() {
  const user = useSessionUser()
  return (permission: Permission) => allows(user, permission)
}

export function useCan(needs: Needs) {
  return allows(useSessionUser(), needs)
}
