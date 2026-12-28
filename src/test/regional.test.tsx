import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { choose, fakeApi, openApp, staff, typeDate } from './app'

let api: ReturnType<typeof fakeApi>
const vietnam = { timezone: 'Asia/Ho_Chi_Minh', dateFormat: 'dd/MM/yyyy', timeFormat: '24h' }
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
})

// The next file would get this app's modules, and with them its time zone.
afterAll(() => vi.resetModules())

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
    await screen.findByText('Đã lưu cài đặt ngày giờ.')
    const { body } = api.requests.find(({ method }) => method === 'PATCH') ?? {}
    expect(body).toEqual({
      timezone: 'Asia/Tokyo',
      dateFormat: 'yyyy-MM-dd',
      timeFormat: '12h',
      seen: vietnam,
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
