import { screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { LANGUAGE_KEY, fakeApi, openApp, staff } from './app'

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
})

/** What the page starts in when it's loaded again. jsdom can't do that, and says so. */
const remembered = () => localStorage.getItem(LANGUAGE_KEY)

describe('the language of the panel', () => {
  it('is English for who chose it', async () => {
    api.signedIn = { ...staff(7, 'Grace'), language: 'en' }
    await openApp('/users', 'en')
    await screen.findByRole('heading', { name: 'Staff' })
    expect(await screen.findByRole('link', { name: 'Orders' })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Nhân viên|Đơn hàng/)
  })

  it('says "the" before a country that has it', async () => {
    api.signedIn = { ...staff(7, 'Grace', 'editor'), language: 'en' }
    const regional = api.on['GET /v1/regional-settings'] as () => object
    api.on['GET /v1/regional-settings'] = () => ({ ...regional(), country: 'US' })
    api.on['GET /v1/countries'] = () => [
      {
        ...regional(),
        code: 'US',
        taxName: 'Sales tax',
        taxRateBps: null,
        taxIncluded: false,
      },
    ]
    api.on['GET /v1/categories'] = () => ({
      items: [],
      total: 0,
      page: 1,
      pageSize: 100,
      pageCount: 1,
    })
    await openApp('/taxes', 'en')
    expect(await screen.findByText(/^In the US it's Sales tax, added when/)).toBeTruthy()
  })

  it('is chosen in the menu of the account', async () => {
    const user = userEvent.setup()
    await openApp('/users')
    await user.click(await screen.findByRole('button', { name: 'Tài khoản của Grace' }))
    const vietnamese = await screen.findByRole('menuitemradio', { name: 'Tiếng Việt' })
    expect(vietnamese.getAttribute('aria-checked')).toBe('true')
    await user.click(screen.getByRole('menuitemradio', { name: 'English' }))

    await waitFor(() => expect(remembered()).toBe('en'))
    expect(api.requests).toContainEqual({
      method: 'PATCH',
      path: '/v1/me',
      body: { language: 'en' },
    })
  })

  it('stays when the API refuses', async () => {
    const user = userEvent.setup()
    await openApp('/users')
    await user.click(await screen.findByRole('button', { name: 'Tài khoản của Grace' }))
    api.signedIn = null
    await user.click(await screen.findByRole('menuitemradio', { name: 'English' }))
    await screen.findByRole('heading', { name: 'Đăng nhập' })
    expect(remembered()).toBe('vi')
  })

  it('follows the person to another device', async () => {
    api.signedIn = { ...staff(7, 'Grace'), language: 'en' }
    void openApp('/users')
    await waitFor(() => expect(remembered()).toBe('en'))
  })

  it("is the shop's on the login page of a new device", async () => {
    api.signedIn = null
    api.shopLanguage = 'en'
    void openApp('/login')
    await waitFor(() => expect(remembered()).toBe('en'))
  })

  it('stays on the login page after someone signed out', async () => {
    api.signedIn = null
    await openApp('/login', 'en')
    await screen.findByRole('heading', { name: 'Sign in' })
    expect(api.requests.some(({ path }) => path === '/v1/language')).toBe(false)
  })
})
