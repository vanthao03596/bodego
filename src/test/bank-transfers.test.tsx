import { screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { BankTransfer } from '../features/bank-transfers/model'
import type { BankConnection } from '../features/payments/connection'
import { apipay, button, choose, fakeApi, noConnection, openApp, page, problem, staff } from './app'

let api: ReturnType<typeof fakeApi>
const on: BankConnection = {
  ...noConnection,
  watcher: 'apipay',
  name: 'ApiPay',
  reportTo: 'https://admin.example/payments/apipay',
  connected: true,
  automatic: true,
  key: '…1a2b',
  bank: 'MB',
  account: 'VQR0001',
  holder: 'NGUYEN THI AN',
  reports: true,
}
let connection: BankConnection
let settings: Record<string, unknown>

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(1, 'Ada', 'admin')
  connection = noConnection
  settings = {
    cod: true,
    bankTransfer: true,
    online: false,
    bankBin: '970436',
    bankName: 'Vietcombank',
    bankAccount: '0123',
    bankHolder: 'NGUYEN THI AN',
    transferGuide: '',
  }
  api.on['GET /v1/payment-settings'] = () => settings
  api.on['GET /v1/bank-connection'] = () => connection
})

describe('Connecting a company that watches the bank account', () => {
  it('asks for the keys, then for the bank account', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/bank-connection/accounts'] = (body) =>
      (body as { secretKey: string }).secretKey === 'secret'
        ? {
            test: false,
            items: [
              { id: 'a', bank: 'ACB', account: '999', holder: 'SHOP', active: false },
              {
                id: 'b',
                bank: 'MB Bank',
                account: 'VQR0001',
                holder: 'NGUYEN THI AN',
                active: true,
              },
              { id: 'c', bank: 'OCB', account: '555', holder: 'SHOP', active: true },
            ],
          }
        : problem(422, 'Dữ liệu chưa đúng.', { secretKey: 'ApiPay không nhận khóa này.' })
    api.on['PUT /v1/bank-connection'] = (body) => {
      settings = { ...settings, bankAccount: '555', ...(body as { bankBin: string }) }
      return (connection = { ...on, bank: 'OCB', account: '555' })
    }
    await openApp('/payments')
    await user.click(await button('Kết nối ApiPay'))
    const dialog = await screen.findByRole('dialog', { name: 'Kết nối ApiPay' })
    await user.type(within(dialog).getByLabelText('Access Key'), 'shop')
    await user.type(within(dialog).getByLabelText('Secret Key'), 'wrong')
    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục' }))
    await within(dialog).findByText('ApiPay không nhận khóa này.')
    await user.clear(within(dialog).getByLabelText('Secret Key'))
    await user.type(within(dialog).getByLabelText('Secret Key'), 'secret')
    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục' }))

    // The first one that works, and its bank.
    const account = await within(dialog).findByRole('combobox', { name: 'Tài khoản nhận tiền' })
    expect(account.textContent).toContain('VQR0001')
    const bank = within(dialog).getByRole<HTMLInputElement>('combobox', {
      name: 'Ngân hàng trong mã QR',
    })
    expect(bank.value).toMatch(/^MB /)
    await choose(user, account, 'OCB 555 SHOP')
    expect(bank.value).toMatch(/^OCB /)
    await user.click(within(dialog).getByRole('button', { name: 'Kết nối' }))
    await screen.findByText('Đã kết nối ApiPay.')
    expect(api.sent('PUT')).toEqual([
      {
        watcher: 'apipay',
        accessKey: 'shop',
        secretKey: 'secret',
        bankId: 'c',
        bankBin: '970448',
        bankName: 'OCB',
      },
    ])
    // The account in the form above follows.
    expect(screen.getByLabelText<HTMLInputElement>('Số tài khoản').value).toBe('555')
    screen.getByText('Đang bật')
  })

  it('shows what is wrong, and can be turned off', async () => {
    const user = userEvent.setup()
    connection = { ...on, test: false, problem: 'plan', reports: false }
    api.on['POST /v1/bank-connection/check'] = () => (connection = { ...connection, problem: '' })
    api.on['PATCH /v1/bank-connection'] = (body) =>
      (connection = { ...connection, ...(body as { automatic: boolean }) })
    api.on['DELETE /v1/bank-connection'] = () => {
      connection = noConnection
      return null
    }
    await openApp('/payments')
    await screen.findByText(/^Gói ApiPay đã hết hạn/)
    screen.getByText('Có lỗi')
    screen.getByText('…1a2b')
    screen.getByText(/ApiPay chỉ báo tiền vào VQR0001/) // Customers pay to another one.
    screen.getByText('Cửa hàng hỏi ApiPay mỗi phút')
    await user.click(await button('Kiểm tra kết nối'))
    await screen.findByText('Kết nối ApiPay hoạt động tốt.')
    expect(screen.queryByText(/^Gói ApiPay đã hết hạn/)).toBeNull()

    await user.click(await button('Tắt tự xác nhận'))
    await screen.findByText('Đang tắt')
    expect(api.sent('PATCH')).toEqual([{ automatic: false }])
    await user.click(await button('Ngắt kết nối'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Ngắt kết nối ApiPay?' })
    await user.click(within(dialog).getByRole('button', { name: 'Ngắt kết nối' }))
    await screen.findByText('Đã ngắt kết nối ApiPay.')
    await button('Kết nối ApiPay')
  })

  it('offers every one that the server knows, by its own words', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/bank-connection/watchers'] = () => ({
      items: [
        apipay,
        {
          id: 'ledger',
          name: 'Ledger',
          website: 'https://ledger.test',
          whatItNeeds: 'Bạn cần một quyển sổ.',
          whereToFindKeys: 'Khóa nằm ở trang bìa.',
        },
      ],
    })
    api.on['POST /v1/bank-connection/accounts'] = () => ({ test: false, items: [] })
    await openApp('/payments')
    await button('Kết nối ApiPay')
    screen.getByText('Bạn cần một quyển sổ.')
    expect(screen.getByRole('link', { name: 'Mở trang Ledger' })).toHaveProperty(
      'href',
      'https://ledger.test/',
    )
    await user.click(await button('Kết nối Ledger'))
    const dialog = await screen.findByRole('dialog', { name: 'Kết nối Ledger' })
    within(dialog).getByText('Khóa nằm ở trang bìa.')
    await user.type(within(dialog).getByLabelText('Access Key'), 'a')
    await user.type(within(dialog).getByLabelText('Secret Key'), 'b')
    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục' }))
    await within(dialog).findByText(/Liên kết ngân hàng trên trang Ledger/)
    expect(api.sent('POST')).toEqual([{ watcher: 'ledger', accessKey: 'a', secretKey: 'b' }])
  })

  it('needs a server that can keep keys', async () => {
    connection = { ...noConnection, available: false }
    await openApp('/payments')
    await screen.findByText(/SECRETS_KEY/)
    expect(screen.queryByRole('button', { name: 'Kết nối ApiPay' })).toBeNull()
  })

  it('is for people who may change how customers pay', async () => {
    api.signedIn = staff(7, 'Grace', 'viewer')
    await openApp('/payments')
    await screen.findByRole('checkbox', { name: 'Chuyển khoản ngân hàng' })
    expect(screen.queryByText('Tự xác nhận chuyển khoản')).toBeNull()
    expect(api.requests.map(({ path }) => path).join()).not.toContain('/v1/bank-connection')
  })
})

describe('Money without an order', () => {
  const transfer: BankTransfer = {
    id: 5,
    sentAt: '2026-01-02T03:04:00Z',
    amount: 330_000,
    content: 'AN CHUYEN TIEN AO',
    bankReference: 'FT1',
    orderId: null,
    orderNumber: null,
    ignored: false,
  }
  const row = (id: number, balance: number) => ({
    id,
    number: `#${id}`,
    createdAt: '2026-01-02T00:00:00Z',
    customer: 'Nguyễn An',
    phone: null,
    total: 330_000,
    balance,
    arrivedDue: 0,
    profit: null,
    itemCount: 1,
    financialStatus: 'pending',
    fulfillmentStatus: 'unfulfilled',
    returnStatus: 'no_return',
    deliveryStatus: null,
    gateway: 'bank_transfer',
    cancelledAt: null,
    closedAt: null,
    channel: null,
    staff: null,
    city: null,
    note: null,
  })
  let rows: Array<BankTransfer>
  beforeEach(() => {
    rows = [transfer]
    api.on['GET /v1/bank-transfers'] = () => page(rows)
    api.on['GET /v1/orders'] = (_body, query) =>
      page(query.get('due') === '330000' ? [row(1042, -330_000)] : [row(1043, -400_000)])
    api.on['POST /v1/bank-transfers/5/order'] = () => {
      rows = [{ ...transfer, orderId: 1043, orderNumber: '#1043' }]
      return rows[0]
    }
    api.on['PATCH /v1/bank-transfers/5'] = (body) => {
      rows = [{ ...transfer, ...(body as { ignored: boolean }) }]
      return rows[0]
    }
  })

  it('goes to the order that staff choose', async () => {
    const user = userEvent.setup()
    await openApp('/bank-transfers')
    await user.click(await button('Chọn đơn'))
    const dialog = await screen.findByRole('dialog', { name: 'Tiền này của đơn nào?' })
    const submit = within(dialog).getByRole('button', { name: 'Ghi nhận thanh toán' })
    expect(submit).toHaveProperty('disabled', true)
    // One that has exactly this left to pay.
    await user.click(await within(dialog).findByRole('button', { name: /^#1042 Nguyễn An/ }))
    within(dialog).getByText('Khoản này trả đủ đơn #1042.')
    await user.click(within(dialog).getByRole('button', { name: /#1042/ })) // Not that one.
    await user.type(within(dialog).getByRole('combobox', { name: 'Tìm đơn khác' }), '1043')
    await user.click(await screen.findByRole('option', { name: /^#1043/ }))
    within(dialog).getByText('Sau khoản này, đơn #1043 còn thiếu 70.000 ₫.')
    await user.click(submit)
    await screen.findByText('Đã ghi 330.000 ₫ vào đơn #1043.')
    expect(api.sent('POST', '/v1/bank-transfers/5/order')).toEqual([{ orderId: 1043 }])
    await screen.findByRole('link', { name: '#1043' })
  })

  it('can be for something else', async () => {
    const user = userEvent.setup()
    await openApp('/bank-transfers')
    await user.click(await button('Không phải của đơn'))
    await screen.findByText('Đã đánh dấu là không phải của đơn.')
    await user.click(await button('Đưa lại vào chỗ chờ'))
    await button('Chọn đơn')
    expect(api.sent('PATCH')).toEqual([{ ignored: true }, { ignored: false }])
  })

  it('is only shown to who may not record payments', async () => {
    api.signedIn = staff(7, 'Grace', 'viewer')
    await openApp('/bank-transfers')
    await screen.findByText('AN CHUYEN TIEN AO')
    expect(screen.queryByRole('button', { name: 'Chọn đơn' })).toBeNull()
  })
})
