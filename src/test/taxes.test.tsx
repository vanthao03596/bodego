import { screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { choose, fakeApi, openApp, page, staff } from './app'

let api: ReturnType<typeof fakeApi>
const settings = {
  taxName: 'VAT',
  rateBps: 1000,
  categoryRates: [] as Array<{ id: number; name?: string; rateBps: number }>,
  salesIncluded: true,
  purchaseIncluded: false,
  purchaseInCost: false,
}
const button = () => screen.findByRole<HTMLButtonElement>('button', { name: 'Lưu thay đổi' })
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/categories'] = () =>
    page([
      { id: 6, name: 'Sách', groups: [], productCount: 1 },
      { id: 7, name: 'Trà', groups: [], productCount: 1 },
    ])
  api.on['GET /v1/countries'] = () =>
    [
      { code: 'VN', taxName: 'VAT', taxRateBps: 1000 },
      { code: 'DE', taxName: 'VAT', taxRateBps: 1900 },
      { code: 'US', taxName: 'Sales tax', taxRateBps: null, taxIncluded: false },
    ].map((one) => ({
      currency: 'VND',
      currencyDigits: 0,
      locale: 'vi-VN',
      language: 'vi',
      timezone: 'Asia/Ho_Chi_Minh',
      dateFormat: 'dd/MM/yyyy',
      timeFormat: '24h',
      taxIncluded: true,
      ...one,
    }))
  api.on['PATCH /v1/tax-settings'] = (body) => {
    const { seen: _seen, ...saved } = body as typeof settings & { seen: unknown }
    const categoryRates = saved.categoryRates.map((one) => ({ name: 'Sách', ...one }))
    api.on['GET /v1/tax-settings'] = () => ({ ...saved, categoryRates })
    const region = api.on['GET /v1/regional-settings'] as () => object
    api.on['GET /v1/regional-settings'] = () => ({ ...region(), taxName: saved.taxName })
    return { ...saved, categoryRates }
  }
})

describe('The tax settings', () => {
  it('show what a customer pays, and are saved', async () => {
    const user = userEvent.setup()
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
    expect(api.sent('PATCH')).toEqual([{ ...added, seen: settings }])

    // No tax at all needs no rate.
    await user.click(screen.getByRole('radio', { name: /Không tính thuế/ }))
    expect(screen.queryByRole('textbox', { name: 'Thuế suất (%)' })).toBeNull()
    screen.getByText(/khách trả 100\.000\s₫\.$/)
    await user.click(save)
    await screen.findAllByText('Đã lưu cài đặt thuế.')
    expect(api.sent('PATCH').at(-1)).toEqual({
      ...added,
      rateBps: 0,
      salesIncluded: true,
      seen: added,
    })
  })

  it('can have another name, and rates of their own for categories', async () => {
    const user = userEvent.setup()
    await openApp('/taxes')
    const name = await screen.findByRole('textbox', { name: 'Tên thuế' })
    // The shop charges what is usual in its country.
    expect(screen.queryByRole('button', { name: 'Điền giúp' })).toBeNull()
    await user.clear(name)
    await user.type(name, 'GST')
    screen.getByText(/Ở Việt Nam thường là VAT 10%/)

    const add = screen.getByRole('button', { name: 'Thêm danh mục' })
    await user.click(add)
    await user.click(add)
    const boxes = () => screen.getAllByRole('combobox', { name: 'Danh mục' })
    await choose(user, boxes()[0], 'Sách')
    await choose(user, boxes()[1], 'Sách')
    const [, first, second] = screen.getAllByRole('textbox', { name: 'Thuế suất (%)' })
    await user.type(first, '5')
    await user.click(await button())
    await screen.findByText('Danh mục này đã có ở trên.')
    screen.getByText('Nhập từ 0 đến 100.')
    expect(api.sent('PATCH')).toEqual([])
    await user.type(second, '0')
    await user.click(screen.getAllByRole('button', { name: 'Bỏ danh mục này' })[1])
    await user.click(await button())
    await screen.findByText('Đã lưu cài đặt thuế.')
    const renamed = { ...settings, taxName: 'GST', categoryRates: [{ id: 6, rateBps: 500 }] }
    expect(api.sent('PATCH')).toEqual([{ ...renamed, seen: settings }])
    // Everywhere else in the panel it has that name too.
    const nav = within(screen.getByRole('navigation', { name: 'Chính' }))
    await user.click(nav.getByRole('link', { name: 'Báo cáo' }))
    await nav.findByRole('link', { name: 'GST và sổ doanh thu' })
  })

  it('offer what is usual in the country', async () => {
    const user = userEvent.setup()
    const regional = api.on['GET /v1/regional-settings'] as () => object
    api.on['GET /v1/regional-settings'] = () => ({ ...regional(), country: 'DE' })
    await openApp('/taxes')
    await screen.findByText(/Ở Đức thường là VAT 19%/)
    await user.click(screen.getByRole('button', { name: 'Điền giúp' }))
    expect(screen.queryByText(/Ở Đức thường là/)).toBeNull()
    await user.click(await button())
    await screen.findByText('Đã lưu cài đặt thuế.')
    expect(api.sent('PATCH')).toEqual([{ ...settings, rateBps: 1900, seen: settings }])
  })

  it('leave the rate to the shop where every city has its own', async () => {
    const user = userEvent.setup()
    const regional = api.on['GET /v1/regional-settings'] as () => object
    api.on['GET /v1/regional-settings'] = () => ({ ...regional(), country: 'US' })
    await openApp('/taxes')
    await screen.findByText(/Ở Mỹ là Sales tax/)
    await user.click(screen.getByRole('button', { name: 'Điền giúp' }))
    // Not the 10% of Vietnam.
    await user.click(await button())
    await screen.findByText('Nhập thuế suất lớn hơn 0 và không quá 100.')
    // New York City: 100.000 × 8,875%.
    await user.type(screen.getByRole('textbox', { name: 'Thuế suất (%)' }), '8,875')
    expect(screen.queryByText(/Ở Mỹ là/)).toBeNull()
    screen.getByText(/khách trả 108\.875\s₫, trong đó thuế 8\.875\s₫/)
    await user.click(await button())
    await screen.findByText('Đã lưu cài đặt thuế.')
    const sales = { taxName: 'Sales tax', rateBps: 887.5, salesIncluded: false }
    expect(api.sent('PATCH')).toEqual([{ ...settings, ...sales, seen: settings }])
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Thuế suất (%)' }).value).toBe(
      '8,875',
    )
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
