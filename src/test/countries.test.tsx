import { screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

import { choose, fakeApi, openApp, problem, staff } from './app'

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
  api.on['GET /v1/customer-groups'] = () => page([])
})
// The next file would get this app's modules, and with them its country.
afterAll(() => vi.resetModules())

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: 1,
})
const shopIn = (country: 'US' | 'SG') => {
  const region = {
    country,
    currency: `${country}D`,
    currencyDigits: 2,
    currencyFixed: false,
    locale: `en-${country}`,
    language: 'en',
    timezone: 'Asia/Singapore',
    dateFormat: 'dd/MM/yyyy',
    timeFormat: '24h',
    taxName: 'VAT',
  }
  api.on['GET /v1/regional-settings'] = () => region
}
const sent = () => api.requests.findLast(({ method }) => method === 'POST')?.body
const labels = () =>
  [...document.querySelectorAll('main label')].map(({ textContent }) => textContent)
const save = (name: string) => screen.findByRole('button', { name })

it('asks for the address of a customer the way their country writes it', async () => {
  const user = userEvent.setup()
  shopIn('US')
  api.on['POST /v1/customers'] = () => problem(500, '')
  await openApp('/customers/new')
  await screen.findByLabelText('Mã ZIP')
  expect(labels()).toEqual(
    expect.arrayContaining([
      'Tên',
      'Họ',
      'Địa chỉ',
      'Căn hộ, tầng',
      'Thành phố',
      'Bang',
      'Mã ZIP',
      'Số điện thoại nhận hàng',
      'Quốc gia',
    ]),
  )
  expect(labels()).not.toContain('Phường, xã')
  expect(screen.queryByRole('button', { name: 'Dán từ tin nhắn' })).toBeNull()

  await user.type(screen.getByLabelText('Địa chỉ'), '1 Market St')
  await user.type(screen.getByLabelText('Thành phố'), 'San Francisco')
  await user.type(screen.getByRole('combobox', { name: 'Bang' }), 'calif')
  await user.click(await screen.findByRole('option', { name: 'California (CA)' }))
  await user.type(screen.getByLabelText('Mã ZIP'), '9410')
  await user.type(screen.getByLabelText('Số điện thoại nhận hàng'), '0901 234 567')
  await user.type(screen.getByLabelText('Số điện thoại'), '415 555')
  await user.click(await save('Tạo khách hàng'))
  await screen.findByText('Nhập đúng dạng, ví dụ 95014.')
  expect(await screen.findAllByText('Nhập số điện thoại, ví dụ (201) 555-0123.')).toHaveLength(2)
  expect(sent()).toBeUndefined()

  await user.type(screen.getByLabelText('Số điện thoại'), ' 2672')
  await user.type(screen.getByLabelText('Mã ZIP'), '5')
  await user.clear(screen.getByLabelText('Số điện thoại nhận hàng'))
  await user.type(screen.getByLabelText('Số điện thoại nhận hàng'), '415 555 2671')
  await user.click(await save('Tạo khách hàng'))
  await waitFor(() => expect(sent()).toBeDefined())
  expect(sent()).toMatchObject({
    phone: '415 555 2672',
    addresses: [
      {
        address1: '1 Market St',
        city: 'San Francisco',
        state: 'CA',
        postcode: '94105',
        phone: '415 555 2671',
        country: 'US',
      },
    ],
  })
})

it('changes the fields with the country, and forgets what no longer fits', async () => {
  const user = userEvent.setup()
  shopIn('SG')
  await openApp('/customers/new')
  await user.type(await screen.findByLabelText('Mã bưu chính'), '048616')
  expect(labels()).not.toContain('Thành phố')
  await choose(user, screen.getByRole('combobox', { name: 'Quốc gia' }), 'Việt Nam')
  await user.type(await screen.findByRole('combobox', { name: 'Tỉnh, thành phố' }), 'Huế')
  await screen.findByRole('button', { name: 'Dán từ tin nhắn' })
  await choose(user, screen.getByRole('combobox', { name: 'Quốc gia' }), 'Mỹ')
  expect(await screen.findByLabelText('Mã ZIP')).toHaveProperty('value', '')
  expect(screen.getByLabelText('Thành phố')).toHaveProperty('value', '')
})

it('sets the price of delivery by state', async () => {
  const user = userEvent.setup()
  shopIn('US')
  api.on['POST /v1/shipping-zones'] = () => problem(500, '')
  await openApp('/shipping/new')
  const [zone] = await screen.findAllByLabelText('Tên')
  await user.type(zone, 'Bờ Tây')
  const state = await screen.findByRole('combobox', { name: 'Bang' })
  await user.type(state, 'Bavaria')
  await user.type(screen.getByLabelText('Phí vận chuyển'), '4')
  await user.type(screen.getAllByLabelText('Tên')[1], 'UPS')
  await user.click(await save('Tạo khu vực'))
  await screen.findByText('Chọn bang có trong danh sách.')
  await user.clear(state)
  await user.type(state, 'ca')
  await user.tab()
  expect(state).toHaveProperty('value', 'California (CA)')
  await user.click(await save('Thêm nơi'))
  await choose(user, screen.getAllByRole('combobox', { name: 'Quốc gia' })[1], 'Mọi nơi khác')
  expect(screen.getAllByRole('combobox', { name: 'Bang' })).toHaveLength(1)
  await user.click(await save('Tạo khu vực'))
  await waitFor(() => expect(sent()).toBeDefined())
  expect(sent()).toMatchObject({
    regions: [
      { country: 'US', city: 'CA' },
      { country: '*', city: '*' },
    ],
  })
})

it('names the places that a price of delivery is for', async () => {
  shopIn('US')
  const zone = { id: 1, name: 'Bờ Tây', methods: [] }
  const regions = [
    { country: 'US', city: 'CA' },
    { country: 'CA', city: 'ON' },
    { country: 'VN', city: '*' },
  ]
  api.on['GET /v1/shipping-zones'] = () => page([{ ...zone, regions }])
  await openApp('/shipping')
  expect(await screen.findByText('California, Ontario (Canada), Việt Nam')).toBeDefined()
})

it('names the states of orders', async () => {
  const user = userEvent.setup()
  shopIn('US')
  await openApp('/orders?city=CA')
  await screen.findByRole('link', { name: 'Bỏ lọc Khu vực: California' })
  await user.click(await save('Cột'))
  expect(await screen.findByRole('checkbox', { name: 'Bang' })).toBeDefined()
})

it('has no places to compare in Singapore', async () => {
  const user = userEvent.setup()
  shopIn('SG')
  await openApp('/orders')
  await user.click(await save('Cột'))
  await screen.findByRole('checkbox', { name: 'Ngày' })
  expect(screen.queryByRole('checkbox', { name: /Tỉnh|Thành phố|Bang/ })).toBeNull()
})

it('writes the phones of drafts the way people there do', async () => {
  shopIn('US')
  const draft = { id: 'd1', draft: true, channel: null, itemCount: 1, subtotal: 100 }
  const phone = '+14155552671'
  api.on['GET /v1/draft-orders'] = () =>
    page([
      { ...draft, customer: 'Mary', contact: phone, updatedAt: '2026-12-01T00:00:00Z' },
      { ...draft, id: 'd2', customer: phone, contact: phone, updatedAt: '2026-12-01T00:00:00Z' },
    ])
  await openApp('/drafts')
  const row = await screen.findByRole('row', { name: /Mary/ })
  expect(row.textContent).toContain('(415) 555-2671')
  expect(screen.getByRole('link', { name: '(415) 555-2671' })).toBeDefined()
})
