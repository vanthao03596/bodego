import { useSyncExternalStore } from 'react'

import { http } from '../api/http'
import { session, sessionSchema } from './session'

export interface Credentials {
  email: string
  password: string
}

/** Read by route guards through router context, and by components directly. */
export const auth = {
  getUser: () => session.get()?.user ?? null,
  isAuthenticated: () => session.get() !== null,
  async login(credentials: Credentials) {
    // Expects `{ token, user }` back. Change the path or `sessionSchema` to match your backend.
    const result = await http.post('/auth/login', sessionSchema, {
      body: credentials,
      public: true,
    })
    session.set(result)
  },
  logout() {
    session.set(null)
  },
  subscribe: session.subscribe,
}

export type Auth = typeof auth

export function useSessionUser() {
  return useSyncExternalStore(session.subscribe, auth.getUser)
}
