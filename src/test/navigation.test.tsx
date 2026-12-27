import { screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { sidebarCollapsed } from '../routes/_app/-components/sidebar'
import { fakeApi, openApp, staff } from './app'

let api: ReturnType<typeof fakeApi>

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
})

afterEach(() => vi.unstubAllGlobals())

const menu = () => screen.findByRole('navigation', { name: 'Chính' })
const button = (name: string) => screen.findByRole('button', { name })

describe('The sidebar', () => {
  it('shows the pages of the open group only, and marks one page', async () => {
    const { router } = await openApp('/channels')
    const nav = within(await menu())
    expect(nav.getByRole('link', { name: 'Vai trò' })).toBeTruthy()
    expect(nav.queryByRole('link', { name: 'Bộ sưu tập' })).toBeNull()
    expect(nav.getAllByRole('link', { current: 'page' }).map((link) => link.textContent)).toEqual([
      'Kênh bán hàng',
    ])

    await router.navigate({ to: '/products/new' })
    await nav.findByRole('link', { name: 'Bộ sưu tập' })
    expect(nav.queryByRole('link', { name: 'Vai trò' })).toBeNull()
  })

  it('keeps the customer groups among the settings for people who may not see customers', async () => {
    api.signedIn = staff(8, 'Kim', [])
    await openApp('/channels')
    const nav = within(await menu())
    expect(nav.getByRole('link', { name: 'Nhóm khách hàng' })).toBeTruthy()
    expect(nav.queryByRole('link', { name: 'Khách hàng' })).toBeNull()
  })

  it('collapses to icons that keep their names, and remembers it', async () => {
    const user = userEvent.setup()
    await openApp('/channels')
    await user.click(await button('Thu gọn menu'))
    const toggle = await button('Mở rộng menu')
    expect(document.activeElement).toBe(toggle)
    const nav = within(await menu())
    expect(nav.getByRole('link', { name: 'Sản phẩm' })).toBeTruthy()
    expect(nav.queryByRole('link', { name: 'Vai trò' })).toBeNull()

    expect(sidebarCollapsed()).toBe(true)

    await user.click(toggle)
    expect(within(await menu()).getByRole('link', { name: 'Vai trò' })).toBeTruthy()
    expect(sidebarCollapsed()).toBe(false)
  })

  it('is behind a button on a phone, with every page', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('width'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const user = userEvent.setup()
    await openApp('/channels')
    const open = await button('Mở menu')
    expect(screen.queryByRole('navigation', { name: 'Chính' })).toBeNull()
    await user.click(open)
    const nav = within(await menu())
    for (const name of ['Bộ sưu tập', 'Chuyển kho', 'Bảng giá', 'Vai trò'])
      expect(nav.getByRole('link', { name })).toBeTruthy()
  })
})
