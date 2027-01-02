import { RouterProvider } from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { onTestFinished, vi } from 'vitest'

import type { Company } from '../features/carriers/model'
import type { BankConnection, Watcher } from '../features/payments/connection'
import type { User } from '../features/users/model'
import type { Role } from '../features/roles/api'
import { permissionGroups } from '../lib/auth/permissions'
import type { Permission } from '../lib/auth/permissions'
import type { SessionUser } from '../lib/auth/session'
import type { Language } from '../lib/text'

/*
 * Runs the real app (router, guards, cache, forms) against a small fake API.
 * Only `fetch` is replaced.
 */

export const SESSION_KEY = 'shop-admin.user'
export const LANGUAGE_KEY = 'shop-admin.language'

export const ann: User = {
  id: 1,
  name: 'Ann Lee',
  email: 'ann@example.com',
  roleId: 3,
  role: 'Người xem',
  admin: false,
  status: 'active',
  createdAt: '2026-01-01T00:00:00Z',
}

const every = permissionGroups.flatMap(({ permissions }) => Object.keys(permissions))

/** Someone signed in, with one of the usual roles or with only these permissions. */
export const staff = (
  id: number,
  name: string,
  role: 'admin' | 'editor' | 'viewer' | ReadonlyArray<Permission> = 'admin',
): SessionUser => ({
  id,
  name,
  admin: role === 'admin',
  permissions:
    typeof role !== 'string'
      ? [...role]
      : role === 'viewer'
        ? every.filter(
            (permission) =>
              permission.endsWith('.view') && !/^(costs|contacts|purchases)/.test(permission),
          )
        : every,
  language: 'vi',
})

export const roles: Array<Role> = [
  { id: 1, name: 'Quản trị viên', admin: true, permissions: [] },
  { id: 2, name: 'Biên tập viên', admin: false, permissions: every },
  { id: 3, name: 'Người xem', admin: false, permissions: ['orders.view'] },
].map((role) => ({ ...role, description: '', memberCount: 1 }))

/** The regional settings of the shop. */
export const vietnam = {
  country: 'VN',
  currency: 'VND',
  currencyDigits: 0,
  currencyFixed: false,
  locale: 'vi-VN',
  language: 'vi',
  timezone: 'Asia/Ho_Chi_Minh',
  dateFormat: 'dd/MM/yyyy',
  timeFormat: '24h',
  taxName: 'VAT',
}

/** What confirms bank transfers, in a shop that hasn't connected it. */
export const noConnection: BankConnection = {
  available: true,
  watcher: '',
  name: '',
  reportTo: '',
  connected: false,
  automatic: false,
  key: '',
  test: false,
  bank: '',
  account: '',
  holder: '',
  reports: false,
  problem: '',
  checkedAt: null,
}

export const apipay: Watcher = {
  id: 'apipay',
  name: 'ApiPay',
  website: 'https://my.apipay.vn',
  whatItNeeds: 'Bạn cần một tài khoản ApiPay.',
  whereToFindKeys: 'Tạo khóa trên trang ApiPay.',
}

/** A list as the API sends it, all on one page. */
export const page = <T,>(items: Array<T>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})

export const button = (name: string | RegExp) =>
  screen.findByRole<HTMLButtonElement>('button', { name })

/** Chooses from a select, as a person does: open it, then press the option. */
export async function choose(user: UserEvent, select: HTMLElement, option: string) {
  await user.click(select)
  await user.click(await screen.findByRole('option', { name: option }))
}

/** Types into a date field, digit by digit: the time if it asks for one, then day, month, year. */
export async function typeDate(user: UserEvent, label: string, digits: string) {
  const group = await screen.findByRole('group', { name: label })
  await user.click(within(group).getAllByRole('spinbutton')[0])
  await user.keyboard(digits)
}

/** The API sends the role's name along with its id. */
function withRole(user: User): User {
  const role = roles.find(({ id }) => id === user.roleId)
  return { ...user, role: role?.name ?? '', admin: role?.admin ?? false }
}

interface RecordedRequest {
  method: string
  path: string
  body: unknown
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
/** An error as the API sends it. */
export const problem = (status: number, detail: string, fields: Record<string, string> = {}) =>
  json(
    {
      status,
      detail,
      errors: Object.entries(fields).map(([field, message]) => ({
        location: `body.${field}`,
        message,
      })),
    },
    status,
  )

type Handler = (body: unknown, query: URLSearchParams) => unknown

/* Two carriers, as the API describes them. */
const ghn: Company = {
  id: 'ghn',
  name: 'GHN',
  fullName: 'Giao Hàng Nhanh (GHN)',
  accountPage: 'https://ghn.example',
  whatItNeeds: 'Bạn cần token API của tài khoản GHN.',
  whereToFindToken: 'Đăng nhập GHN rồi sao chép Token API.',
  needsShopCode: false,
  asksForSize: true,
  asksForTransport: false,
  inspections: ['CHOXEMHANGKHONGTHU', 'CHOTHUHANG', 'KHONGCHOXEMHANG'],
  insurance: { min: 0, max: 5_000_000 },
  labelSizes: ['a5', '80x80'],
  tracking: 'https://ghn.example/?code=',
}
const ghtk: Company = {
  ...ghn,
  id: 'ghtk',
  name: 'GHTK',
  fullName: 'Giao Hàng Tiết Kiệm (GHTK)',
  needsShopCode: true,
  asksForSize: false,
  asksForTransport: true,
  inspections: ['CHOXEMHANGKHONGTHU', 'KHONGCHOXEMHANG'],
  insurance: { min: 1, max: 100_000_000 },
  labelSizes: ['a6', 'a5'],
  tracking: 'https://ghtk.example/',
}
export const companies = [ghn, ghtk]

/** What takes online payments, as the API describes it. */
export const gateway =
  (id: string, name: string, test = false) =>
  () => ({
    items: [{ id, name, test, used: true }],
  })

/** One user in the database, changeable by the test as if by another admin. */
export function fakeApi() {
  const api = {
    user: { ...ann },
    deleted: false,
    requests: [] as Array<RecordedRequest>,
    /** The bodies that were sent with this method, to any path or this one. */
    sent: (method: string, path?: string): Array<unknown> =>
      api.requests
        .filter((request) => request.method === method && (!path || request.path === path))
        .map(({ body }) => body),
    /** Whose cookie the browser has. */
    signedIn: null as SessionUser | null,
    /** What the login page is in for someone new. */
    shopLanguage: 'vi' as Language,
    /** Emails another user already has: saving one gets a 409. */
    takenEmails: new Set<string>(),
    /** Paths that the person's role doesn't allow. */
    forbidden: new Set<string>(),
    /** More endpoints: `api.on['GET /v1/orders/1'] = () => order`. For an error return a `problem`. */
    on: {
      'GET /v1/orders/staff': () => ({ items: [] }),
      // Every page asks how many orders there are to ship.
      'GET /v1/orders/counts': () => ({
        shipping: 0,
        payment: 0,
        inTransit: 0,
        refund: 0,
        return: 0,
      }),
      // And how many reviews there are to approve.
      'GET /v1/reviews/counts': () => ({ waiting: 0 }),
      'GET /v1/dashboard/todo': () => ({ orders: null, stock: null, reviews: null }),
      'GET /v1/roles': () => page(roles),
      // The product form finds the colors of option values in it.
      'GET /v1/colors': () => page([]),
      // The product form has a box for each one in the template of the category.
      'GET /v1/specs': () => page([]),
      // The orders and the dashboard can be of one of them.
      'GET /v1/channels': () => page([]),
      'GET /v1/tax-settings': () => ({
        taxName: 'VAT',
        rateBps: 1000,
        categoryRates: [],
        salesIncluded: true,
        purchaseIncluded: false,
        purchaseInCost: false,
      }),
      'GET /v1/payment-settings': () => ({
        cod: true,
        bankTransfer: false,
        online: false,
        bankBin: '',
        bankName: '',
        bankAccount: '',
        bankHolder: '',
        transferGuide: '',
      }),
      'GET /v1/bank-connection': () => noConnection,
      'GET /v1/bank-connection/watchers': () => ({ items: [apipay] }),
      'GET /v1/payment-gateways': () => ({ items: [] }),
      'GET /v1/orders/emails': () => ({ on: true }),
      'GET /v1/carriers/companies': () => ({ items: companies }),
      'GET /v1/return-settings': () => ({ days: 0, online: true }),
      'GET /v1/website-settings': () => ({
        logoImageId: null,
        brandColor: '#2b3a63',
        groundColor: '#f3f1ec',
        fonts: 'modern',
        blocks: [],
        draft: null,
        schedule: null,
        webUrl: '',
      }),
      'GET /v1/regional-settings': () => vietnam,
      'GET /v1/list-settings': () => ({ views: [], columns: [] }),
      'GET /v1/orders': () => page([]),
    } as Record<string, Handler>,
    /** For paths that aren't known beforehand. Undefined means: not handled. */
    fallback: undefined as ((method: string, path: string, body: unknown) => unknown) | undefined,
  }

  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const { pathname, searchParams } = new URL(input, 'http://localhost')
    const method = init.method ?? 'GET'
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    api.requests.push({ method, path: pathname, body })

    if (pathname === '/auth/logout') {
      api.signedIn = null
      return new Response(null, { status: 204 })
    }
    if (pathname === '/v1/language') return json({ language: api.shopLanguage })
    if (!api.signedIn) return problem(401, 'sign in first')
    if (pathname === '/v1/me') {
      if (method === 'PATCH') api.signedIn = { ...api.signedIn, ...(body as Partial<SessionUser>) }
      return json(api.signedIn)
    }
    if (api.forbidden.has(pathname)) return problem(403, 'Bạn không có quyền làm việc này.')
    const handler = api.on[`${method} ${pathname}`]
    if (handler) {
      const answer = await handler(body, searchParams)
      return answer instanceof Response ? answer : json(answer)
    }
    if (pathname === '/v1/users') {
      if (method === 'POST') {
        api.user = withRole({ ...ann, ...(body as Partial<User>) })
        return json(api.user, 201)
      }
      return json(page(api.deleted ? [] : [api.user]))
    }
    if (pathname === '/v1/users/1' && !api.deleted) {
      if (method === 'DELETE') {
        api.deleted = true
        return new Response(null, { status: 204 })
      }
      if (method === 'PATCH') {
        const changes = body as Partial<User>
        if (changes.email && api.takenEmails.has(changes.email)) {
          return problem(409, 'already in use', { email: 'Already in use.' })
        }
        api.user = withRole({ ...api.user, ...changes })
      }
      return json(api.user)
    }
    const answer = api.fallback?.(method, pathname, body)
    if (answer !== undefined) return json(answer)
    return problem(404, `no handler for ${method} ${pathname}`)
  })

  return api
}

/** Loads the app at `path`, like opening it in a new tab, where it was last read in `language`. */
export async function openApp(path: string, language?: Language) {
  localStorage.clear()
  if (language) localStorage.setItem(LANGUAGE_KEY, language)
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
    // The next file would get both, and with them this language.
    localStorage.clear()
    if (language) vi.resetModules()
  })

  render(<RouterProvider router={router} />)
  return { router, queryClient }
}

/** What this tab sees when another tab signs in or out (null): one cookie, so one session. */
export function changeSessionInAnotherTab(
  api: ReturnType<typeof fakeApi>,
  user: SessionUser | null,
) {
  api.signedIn = user
  const newValue = user ? String(user.id) : 'signed-out'
  localStorage.setItem(SESSION_KEY, newValue)
  window.dispatchEvent(new StorageEvent('storage', { key: SESSION_KEY, newValue }))
}
