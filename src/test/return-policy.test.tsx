import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { fakeApi, openApp, staff } from './app'

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
})

describe('The return settings', () => {
  it('say what the customer is promised, and are saved', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/return-settings'] = (body) => {
      const { seen: _seen, ...changes } = body as Record<string, unknown>
      const saved = { days: 0, online: true, ...changes }
      api.on['GET /v1/return-settings'] = () => saved
      return saved
    }
    await openApp('/return-policy')
    await screen.findByText('Trang bán hàng không nhắc đến đổi trả.')
    const days = screen.getByRole('textbox', { name: 'Số ngày khách được đổi trả' })
    await user.type(days, '400')
    const save = screen.getByRole('button', { name: 'Lưu thay đổi' })
    await user.click(save)
    await screen.findByText('Nhập số ngày từ 0 đến 365.')
    await user.clear(days)
    await user.type(days, '7')
    screen.getByText(/được đổi trả đến hết ngày \d\d\/\d\d\/\d{4}\./)
    await user.click(save)
    await screen.findByText('Đã lưu cài đặt đổi trả.')
    const saves = api.requests.filter(({ method }) => method === 'PATCH')
    expect(saves.map(({ body }) => body)).toEqual([{ days: 7, seen: { days: 0 } }])
  })
})
