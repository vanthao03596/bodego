import { RouterProvider } from '@tanstack/react-router'
import { cleanup, render } from '@testing-library/react'
import { onTestFinished, vi } from 'vitest'

import type { User } from '../features/users/model'
import type { Session } from '../lib/auth/session'

/*
 * Runs the real app (router, guards, cache, forms) against a small fake API.
 * Only `fetch` is replaced.
 */

export const SESSION_KEY = 'admin.session'

export const ann: User = {
  id: 1,
  name: 'Ann Lee',
  email: 'ann@example.com',
  role: 'viewer',
  status: 'active',
  createdAt: '2026-01-01T00:00:00Z',
}

export function sessionFor(id: number, name: string): Session {
  return { token: `token-${id}`, user: { id, name, email: `${name.toLowerCase()}@example.com` } }
}

interface RecordedRequest {
  method: string
  path: string
  token: string | null
  body: unknown
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** One user in the database, changeable by the test as if by another admin. */
export function fakeApi() {
  const api = {
    user: { ...ann },
    deleted: false,
    requests: [] as Array<RecordedRequest>,
    /** Tokens that get a 401. */
    revoked: new Set<string>(),
    /** Emails another user already has: saving one gets a 409. */
    takenEmails: new Set<string>(),
    /** What `POST /auth/login` answers. */
    login: sessionFor(7, 'Grace'),
  }

  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const { pathname } = new URL(input, 'http://localhost')
    const method = init.method ?? 'GET'
    const token = new Headers(init.headers).get('Authorization')?.replace('Bearer ', '') ?? null
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    api.requests.push({ method, path: pathname, token, body })

    if (pathname === '/api/auth/login') return json(api.login)
    if (!token || api.revoked.has(token)) return json({ message: 'Your session has ended.' }, 401)
    if (pathname === '/api/users') {
      if (method === 'POST') {
        api.user = { ...ann, ...(body as Partial<User>) }
        return json(api.user, 201)
      }
      const items = api.deleted ? [] : [api.user]
      const total = items.length
      return json({ items, total, page: 1, pageSize: 25, pageCount: total })
    }
    if (pathname === '/api/users/1' && !api.deleted) {
      if (method === 'DELETE') {
        api.deleted = true
        return new Response(null, { status: 204 })
      }
      if (method === 'PATCH') {
        const changes = body as Partial<User>
        if (changes.email && api.takenEmails.has(changes.email)) {
          return json({ message: 'Conflict.', fieldErrors: { email: 'Already in use.' } }, 409)
        }
        Object.assign(api.user, changes)
      }
      return json(api.user)
    }
    return json({ message: `No handler for ${method} ${pathname}` }, 404)
  })

  return api
}

/** Loads the app at `path`, like opening it in a new tab. */
export async function openApp(path: string, session: Session | null) {
  localStorage.clear()
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  window.history.replaceState(null, '', path)

  // The session, router and query client are created when their modules load.
  vi.resetModules()
  // The router plugin's hot-reload code would otherwise find the previous app here
  // and put its components, with their old session, into the new one.
  Reflect.deleteProperty(window, '__TSR_ROUTER__')
  const listen = vi.spyOn(window, 'addEventListener')
  const { router, queryClient } = await import('../router')

  // All tests in a file share one `window`. Close this "tab" completely, or it
  // would still react to the next test's navigation and storage events.
  onTestFinished(() => {
    cleanup()
    router.history.destroy()
    queryClient.clear()
    for (const [type, listener, options] of listen.mock.calls) {
      window.removeEventListener(type, listener, options)
    }
    listen.mockRestore()
  })

  render(<RouterProvider router={router} />)
  return { router, queryClient }
}

/** What this tab sees when another tab signs in (a session) or out (null). */
export function changeSessionInAnotherTab(session: Session | null) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  else localStorage.removeItem(SESSION_KEY)
  window.dispatchEvent(new StorageEvent('storage', { key: SESSION_KEY }))
}
