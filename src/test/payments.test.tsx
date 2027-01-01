import { screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { button, fakeApi, gateway, openApp, staff } from './app'
import { more, order, ordersApi } from './orders'

let api: ReturnType<typeof fakeApi>
const settings = {
  cod: true,
  bankTransfer: false,
  online: false,
  bankBin: '',
  bankName: '',
  bankAccount: '',
  bankHolder: '',
  transferGuide: '',
}
beforeEach(() => {
  api = fakeApi()
  api.on['GET /v1/payment-gateways'] = gateway('stripe', 'Stripe')
  api.on['PATCH /v1/payment-settings'] = (body) => ({ ...settings, ...(body as object) })
  api.signedIn = staff(1, 'Ada', 'admin')
})

// The next file would get this app's modules, and with them its currency.
afterAll(() => vi.resetModules())

const box = (name: string) => screen.findByRole('checkbox', { name })
const save = () => userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))

describe('How customers pay', () => {
  it('asks for the account behind a VietQR code', async () => {
    const user = userEvent.setup()
    await openApp('/payments')
    const cod = await box('Trả tiền khi nhận hàng')
    expect(cod).toHaveProperty('disabled', true) // The only one there is.
    expect(screen.queryByRole('combobox', { name: 'Ngân hàng' })).toBeNull()
    await user.click(await box('Chuyển khoản ngân hàng'))
    expect(cod).toHaveProperty('disabled', false)
    await save()
    await screen.findByText('Chọn ngân hàng nhận tiền.')
    screen.getByText('Nhập số tài khoản nhận tiền.')

    await user.type(screen.getByRole('combobox', { name: 'Ngân hàng' }), 'ngoại thương')
    await user.click(await screen.findByRole('option', { name: /^Vietcombank/ }))
    await user.type(screen.getByLabelText('Số tài khoản'), '0123 456.789')
    await user.type(screen.getByLabelText('Tên chủ tài khoản'), 'NGUYEN THI AN')
    await user.click(cod)
    await save()
    await screen.findByText('Đã lưu cài đặt thanh toán.')
    expect(api.sent('PATCH')).toEqual([
      {
        cod: false,
        bankTransfer: true,
        bankBin: '970436',
        bankName: 'Vietcombank',
        bankAccount: '0123456789',
        bankHolder: 'NGUYEN THI AN',
        seen: { cod: true, bankTransfer: false, bankBin: '', bankAccount: '', bankHolder: '' },
      },
    ])
  })

  it('asks for instructions where there are no such codes', async () => {
    const user = userEvent.setup()
    const vietnam = api.on['GET /v1/regional-settings']?.(
      undefined,
      new URLSearchParams(),
    ) as object
    api.on['GET /v1/regional-settings'] = () => ({
      ...vietnam,
      country: 'SG',
      currency: 'SGD',
      currencyDigits: 2,
      locale: 'en-SG',
    })
    await openApp('/payments')
    await user.click(await box('Chuyển khoản ngân hàng'))
    expect(screen.queryByRole('combobox', { name: 'Ngân hàng' })).toBeNull()
    await save()
    await screen.findByText('Viết cho khách biết chuyển tiền vào đâu.')
    await user.type(screen.getByLabelText('Hướng dẫn chuyển khoản'), 'PayNow UEN 201912345K')
    await save()
    await screen.findByText('Đã lưu cài đặt thanh toán.')
    expect(api.sent('PATCH')).toMatchObject([
      { bankTransfer: true, transferGuide: 'PayNow UEN 201912345K' },
    ])
  })

  it('says how to get a gateway, and leaves the settings to who may change them', async () => {
    api.on['GET /v1/payment-gateways'] = () => ({ items: [] })
    api.signedIn = staff(7, 'Grace', 'viewer')
    await openApp('/payments')
    const online = await box('Thanh toán online')
    expect(online).toHaveProperty('disabled', true)
    screen.getByText(/Chưa nối cổng thanh toán/)
    expect(screen.queryByRole('button', { name: 'Lưu thay đổi' })).toBeNull()
    within(screen.getByRole('main')).getByText('Trả tiền khi nhận hàng')
  })
})

it('names a gateway as the API does', async () => {
  api.on['GET /v1/payment-gateways'] = gateway('vnpay', 'VNPAY')
  await openApp('/payments')
  await screen.findByText(/trên trang của VNPAY/)
  expect(await box('Thanh toán online')).toHaveProperty('disabled', false)
})

describe('Money that came through the gateway', () => {
  const sale = (id: number, gateway: string, amount: number, status = 'success') => ({
    id,
    kind: 'sale',
    status,
    gateway,
    amount,
    createdAt: '2026-01-02T03:05:00Z',
  })
  const paid = (...transactions: Array<ReturnType<typeof sale>>) => {
    api = ordersApi()
    api.on['GET /v1/payment-gateways'] = gateway('stripe', 'Stripe')
    const shown = { ...order, financialStatus: 'paid', paid: 330_000, balance: 0, transactions }
    api.on['GET /v1/orders/1'] = () => shown
    api.on['POST /v1/orders/1/refunds'] = () => shown
  }

  it('goes back the same way', async () => {
    const user = userEvent.setup()
    paid(sale(1, 'stripe', 330_000, 'pending'), sale(2, 'stripe', 330_000))
    await openApp('/orders/1')
    await more(user, 'Hoàn tiền')
    const dialog = await screen.findByRole('dialog', { name: 'Hoàn tiền' })
    within(dialog).getByText(/^Stripe chuyển trả khách ngay khi bạn bấm/)
    await user.clear(within(dialog).getByLabelText('Số tiền'))
    await user.type(within(dialog).getByLabelText('Số tiền'), '50000')
    await user.click(within(dialog).getByRole('button', { name: 'Hoàn tiền qua Stripe' }))
    await screen.findByText('Đã hoàn 50.000 ₫ cho khách.')
    expect(api.sent('POST', '/v1/orders/1/refunds')[0]).toMatchObject({
      amount: 50_000,
      refundOutside: false,
    })
  })

  it('stays there when staff gave it back themselves', async () => {
    const user = userEvent.setup()
    paid(sale(2, 'stripe', 200_000), sale(3, 'cash', 130_000))
    await openApp('/orders/1')
    await more(user, 'Hoàn tiền')
    const dialog = await screen.findByRole('dialog', { name: 'Hoàn tiền' })
    within(dialog).getByText(/Khách trả 200.000 ₫ qua Stripe, phần còn lại bạn tự trả/)
    await user.type(within(dialog).getByLabelText('Số tiền'), '1000')
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'Tôi đã trả lại bằng cách khác' }),
    )
    within(dialog).getByText(/Hệ thống không chuyển tiền/)
    await user.click(await button('Ghi nhận hoàn tiền'))
    await screen.findByText(/^Đã ghi nhận hoàn/)
    expect(api.sent('POST', '/v1/orders/1/refunds')[0]).toMatchObject({ refundOutside: true })
  })
})
