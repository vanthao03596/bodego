import { useSyncExternalStore } from 'react'

import { ApiError } from '../api/errors'
import { http } from '../api/http'
import type { Permission } from './permissions'
import { SESSION_KEY, allows, session, sessionUserSchema } from './session'
import { t } from '../text'
import type { Language } from '../text'
import { readIn, startIn } from '../text/remembered'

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
    session.set(null)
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
      throw new ApiError(t('Không kết nối được với máy chủ nên bạn vẫn đang đăng nhập.'), 0)
    }
    if (!response.ok) throw new ApiError(t('Chưa đăng xuất được. Hãy thử lại.'), response.status)
    session.set(null)
  },
  /** Their own language, on every device. The page loads again in it. */
  async speak(language: Language) {
    await http.patch('/me', sessionUserSchema, { body: { language } })
    await readIn(language)
  },
  /** The API said the session is over. */
  expire: () => session.set(null),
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
  // If this fails, the next request finds out.
  fetchUser().catch(() => {})
})

export function useSessionUser() {
  return useSyncExternalStore(session.subscribe, auth.getUser)
}

/** Tells what the signed-in person may do. The API checks it again. */
export function usePermissions() {
  const user = useSessionUser()
  return (permission: Permission) => allows(user, permission)
}

export function useCan(needs: Permission | 'admin') {
  return allows(useSessionUser(), needs)
}
