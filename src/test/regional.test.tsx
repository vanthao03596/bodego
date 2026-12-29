import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { choose, fakeApi, openApp, staff, typeDate } from './app'

let api: ReturnType<typeof fakeApi>
const vietnam = {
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
const singapore = {
  country: 'SG',
  currency: 'SGD',
  currencyDigits: 2,
  locale: 'en-SG',
  language: 'en',
  timezone: 'Asia/Singapore',
  dateFormat: 'dd/MM/yyyy',
  timeFormat: '12h',
  taxName: 'GST',
}
const start = ({ country, ...usual }: typeof singapore, taxRateBps: number | null) => ({
  code: country,
  taxRateBps,
  taxIncluded: taxRateBps !== null,
  ...usual,
})
beforeEach(() => {
  api = fakeApi()
  api.on['GET /v1/countries'] = () => [
    start(vietnam, 1000),
    start(singapore, 900),
    start(
      {
        ...singapore,
        country: 'US',
        currency: 'USD',
        locale: 'en-US',
        dateFormat: 'MM/dd/yyyy',
        taxName: 'Sales tax',
      },
      null,
    ),
  ]
  api.signedIn = staff(7, 'Grace', 'editor')
})

// The next file would get this app's modules, and with them its time zone.
afterAll(() => vi.resetModules())

const field = (name: string) => screen.getByRole('combobox', { name })

describe('The country', () => {
  it('fills in the currency, the time zone and the formats', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/regional-settings'] = () => ({ ...vietnam, ...singapore })
    await openApp('/regional')
    await screen.findByText('Giá sẽ hiện như 150.000 ₫.')
    await choose(user, field('Cửa hàng ở'), 'Mỹ')
    expect(field('Kiểu ngày').textContent).toBe('12/28/2026')
    screen.getByText(/theo thứ tự tháng, ngày, năm/)
    screen.getByText(/Ở Mỹ là Sales tax, cộng thêm khi đặt đơn\./)
    await choose(user, field('Cửa hàng ở'), 'Singapore')
    expect(field('Tiền tệ').textContent).toBe('Đô la Singapore (SGD)')
    expect(field('Ngôn ngữ cho khách').textContent).toBe('Tiếng Anh')
    expect(field('Múi giờ của cửa hàng').textContent).toMatch(/Singapore/)
    screen.getByText(/không quy đổi: 150.000 ₫ thành \$150,000.00/)
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    await screen.findByText('Đã lưu cài đặt.')
    // The tax is still the one of a shop in Vietnam.
    screen.getByText(/Ở Singapore thường là GST 9%, tính sẵn trong giá\./)
    const { body } = api.requests.find(({ method }) => method === 'PATCH') ?? {}
    expect(body).toEqual({
      country: 'SG',
      currency: 'SGD',
      language: 'en',
      timezone: 'Asia/Singapore',
      timeFormat: '12h',
      seen: {
        country: 'VN',
        currency: 'VND',
        language: 'vi',
        timezone: 'Asia/Ho_Chi_Minh',
        timeFormat: '24h',
      },
    })
  })

  it('says that cents are rounded away', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/regional-settings'] = () => ({ ...vietnam, ...singapore })
    await openApp('/regional')
    await screen.findByText('Giá sẽ hiện như $150,000.00.')
    await choose(user, field('Cửa hàng ở'), 'Việt Nam')
    expect(screen.getByText(/không quy đổi/).textContent.replaceAll('\u00a0', ' ')).toMatch(
      /: \$150,000.00 thành 150.000 ₫\. .* làm tròn: \$19.95 thành 20 ₫\./,
    )
  })

  it('can still change after the first order, but not the currency', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/regional-settings'] = () => ({ ...vietnam, currencyFixed: true })
    await openApp('/regional')
    await screen.findByText(/Đã có đơn hàng hoặc đơn nhập hàng/)
    expect(field('Tiền tệ')).toHaveProperty('disabled', true)
    await choose(user, field('Cửa hàng ở'), 'Singapore')
    expect(field('Tiền tệ').textContent).toBe('Đồng Việt Nam (VND)')
    screen.getByText('Giá sẽ hiện như ₫150,000.')
  })
})

describe('The time zone and the date format', () => {
  it('are saved, with a warning about what changes', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/regional-settings'] = (body) => {
      const { seen: _seen, ...changes } = body as Record<string, unknown>
      const saved = { ...vietnam, ...changes }
      api.on['GET /v1/regional-settings'] = () => saved
      return saved
    }
    await openApp('/regional')
    await screen.findByText(/Bây giờ ở cửa hàng là \d\d:\d\d \d\d\/\d\d\/\d{4}\./)
    expect(screen.queryByText(/báo cáo cũ cũng được chia lại/)).toBeNull()
    await choose(user, screen.getByRole('combobox', { name: 'Kiểu ngày' }), '2026-12-28')
    await choose(user, screen.getByRole('combobox', { name: 'Kiểu giờ' }), '2:30 CH')
    screen.getByText(/Bây giờ ở cửa hàng là \d{1,2}:\d\d (SA|CH) \d{4}-\d\d-\d\d\./)
    await choose(
      user,
      screen.getByRole('combobox', { name: 'Múi giờ của cửa hàng' }),
      '(GMT+9) Tokyo, Osaka',
    )
    screen.getByText(/báo cáo cũ cũng được chia lại/)
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    await screen.findByText('Đã lưu cài đặt.')
    const { body } = api.requests.find(({ method }) => method === 'PATCH') ?? {}
    expect(body).toEqual({
      timezone: 'Asia/Tokyo',
      dateFormat: 'yyyy-MM-dd',
      timeFormat: '12h',
      seen: { timezone: 'Asia/Ho_Chi_Minh', dateFormat: 'dd/MM/yyyy', timeFormat: '24h' },
    })
  })

  it('say what a typed time means: a discount until 23:59 lasts the whole day', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/regional-settings'] = () => ({ ...vietnam, timezone: 'Asia/Tokyo' })
    api.on['GET /v1/customer-groups'] = () => ({
      items: [],
      total: 0,
      page: 1,
      pageSize: 100,
      pageCount: 0,
    })
    api.on['POST /v1/discounts'] = () => new Response('{}', { status: 500 })
    await openApp('/discounts/new')
    await user.type(await screen.findByRole('textbox', { name: /^Tên/ }), 'Tết')
    await user.type(screen.getByRole('textbox', { name: /^Mã/ }), 'TET')
    await user.type(screen.getByRole('textbox', { name: 'Giảm (%)' }), '10')
    await typeDate(user, 'Bắt đầu', '000001022030')
    await typeDate(user, 'Kết thúc', '235903022030')
    await user.click(screen.getByRole('button', { name: 'Tạo khuyến mãi' }))
    await expect
      .poll(() => api.requests.find(({ method }) => method === 'POST')?.body)
      .toMatchObject({
        startsAt: '2030-01-31T15:00:00.000Z',
        endsAt: '2030-02-03T14:59:59.999Z',
      })
  })
})
