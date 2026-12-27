import { screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { fakeApi, openApp, staff } from './app'

let api: ReturnType<typeof fakeApi>
const settings = {
  rateBps: 1000,
  salesIncluded: true,
  purchaseIncluded: false,
  purchaseInCost: false,
}
const saves = () => api.requests.filter(({ method }) => method === 'PATCH').map(({ body }) => body)
const button = () => screen.findByRole<HTMLButtonElement>('button', { name: 'Lưu thay đổi' })
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
})

describe('The tax settings', () => {
  it('show what a customer pays, and are saved', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/tax-settings'] = (body) => {
      const { seen: _seen, ...saved } = body as typeof settings & { seen: unknown }
      api.on['GET /v1/tax-settings'] = () => saved
      return saved
    }
    await openApp('/taxes')
    const save = await button()
    expect(save.disabled).toBe(true)
    screen.getByText(/khách trả 100\.000\s₫, trong đó thuế 9\.091\s₫/)
    await user.click(screen.getByRole('radio', { name: /Giá chưa gồm thuế/ }))
    const rate = screen.getByRole('textbox', { name: 'Thuế suất (%)' })
    await user.clear(rate)
    await user.click(save)
    await screen.findByText('Nhập thuế suất lớn hơn 0 và không quá 100.')
    await user.type(rate, '8')
    screen.getByText(/khách trả 108\.000\s₫, trong đó thuế 8\.000\s₫/)
    await user.click(screen.getByRole('checkbox', { name: 'Giá nhập đã gồm thuế' }))
    await user.click(save)
    await screen.findByText('Đã lưu cài đặt thuế.')
    const added = { ...settings, rateBps: 800, salesIncluded: false, purchaseIncluded: true }
    expect(saves()).toEqual([{ ...added, seen: settings }])

    // No tax at all needs no rate.
    await user.click(screen.getByRole('radio', { name: /Không tính thuế/ }))
    expect(screen.queryByRole('textbox', { name: 'Thuế suất (%)' })).toBeNull()
    screen.getByText(/khách trả 100\.000\s₫\.$/)
    await user.click(save)
    await screen.findAllByText('Đã lưu cài đặt thuế.')
    expect(saves().at(-1)).toEqual({ ...added, rateBps: 0, salesIncluded: true, seen: added })
  })

  it('can be read by people who may not change them', async () => {
    api.signedIn = staff(8, 'Vic', 'viewer')
    await openApp('/taxes')
    const chosen = await screen.findByRole('radio', { name: /Giá đã gồm thuế/ })
    expect(chosen.getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).toBeNull()
    const nav = within(screen.getByRole('navigation', { name: 'Chính' }))
    nav.getByRole('link', { name: 'Thuế' })
  })
})
