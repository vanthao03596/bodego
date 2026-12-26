import { useSyncExternalStore } from 'react'

import { ApiError } from '../api/errors'
import { http } from '../api/http'
import type { Permission } from './permissions'
import { SESSION_KEY, session, sessionUserSchema } from './session'

let loading: Promise<void> | undefined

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
    loading ??= fetchUser().catch((error: unknown) => {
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
      throw new ApiError('Không kết nối được với máy chủ nên bạn vẫn đang đăng nhập.', 0)
    }
    if (!response.ok) throw new ApiError('Chưa đăng xuất được. Hãy thử lại.', response.status)
    session.set(null)
  },
  /** The API said the session is over. */
  expire: () => session.set(null),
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

/** Whether the signed-in person may do this. The API checks it again. */
export function useCan(permission: Permission) {
  return useSessionUser()?.permissions.includes(permission) ?? false
}

/** Whether the signed-in person may change the shop. The API checks this again. */
export function useCanEdit() {
  return useCan('products.edit')
}
