import { screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Connection, DeliveryOptions, Offer } from '../features/carriers/api'
import { codTooHigh } from '../features/carriers/model'
import { lastCarrier } from '../features/orders/carrier'
import type { Order } from '../features/orders/model'
import { button, choose, companies, openApp, page, problem, staff } from './app'
import { noOffers, order, ordersApi, parcel } from './orders'

let api: ReturnType<typeof ordersApi>
beforeEach(() => {
  api = ordersApi()
})

const payment = (status: string, amount: number, gateway = 'cod') => ({
  id: 1,
  kind: 'sale',
  status,
  gateway,
  amount,
  createdAt: '',
})
/** To be paid on delivery. */
const cod: Order = {
  ...order,
  shippingAddress: {
    first_name: 'Mai',
    address1: '5 Kim Mã',
    ward: 'Xã Tân Thanh',
    city: 'Tây Ninh',
    country: 'VN',
  },
  transactions: [payment('pending', 330_000)],
}
const waybill = {
  carrier: 'ghn',
  code: 'L1',
  status: 'ready_to_pick',
  test: false,
  cod: 330_000,
  fee: 22_000,
  expectedAt: '2026-01-06T10:00:00Z',
  addressChanged: false,
}
const booked: Order = {
  ...cod,
  fulfillmentStatus: 'fulfilled',
  fulfillmentOrders: [
    {
      ...order.fulfillmentOrders[0],
      parcel: null,
      due: 0,
      lines: [{ id: 31, lineId: 11, remaining: 0, worth: 0 }],
    },
  ],
  fulfillments: [
    { ...parcel, trackingNumber: 'L1', deliveryStatus: 'in_transit', due: 330_000, waybill },
  ],
}
const ghn: Offer = {
  carrier: 'ghn',
  test: false,
  ward: { id: 5, name: 'Phường Ba Đình', province: 'Hà Nội' },
  byName: true,
  wards: [],
  locations: [2],
  defaults: { inspection: 'CHOTHUHANG', length: 20, width: 15, height: 10 },
}
const ghtk: Offer = {
  carrier: 'ghtk',
  test: true,
  ward: null,
  byName: true,
  wards: [],
  locations: [2],
  defaults: { inspection: 'KHONGCHOXEMHANG', length: 20, width: 20, height: 10 },
}
const deliveredBy = (...offers: Offer[]): DeliveryOptions => ({
  offers,
  weights: [{ lineId: 11, weight: 250 }],
})
const sentParcel = {
  weight: 500,
  length: 20,
  width: 15,
  height: 10,
  cod: 330_000,
  insurance: 0,
  inspection: 'CHOTHUHANG',
  transport: 'road',
  note: '',
  wardId: 0,
}

describe('Shipping with a carrier', () => {
  beforeEach(() => {
    localStorage.clear()
    api.on['GET /v1/orders/1'] = () => cod
    api.on['GET /v1/orders/1/carriers'] = () => deliveredBy(ghn)
    api.on['POST /v1/orders/1/waybills/preview'] = () => ({ fee: 22_000, expectedAt: null })
    api.on['POST /v1/orders/1/waybills'] = () => booked
  })

  it('fills in what the order says, and shows the fee before anything is made', async () => {
    const user = userEvent.setup()
    await openApp('/orders/1')
    await user.click(await button('Giao hàng'))
    const dialog = await screen.findByRole('dialog', { name: 'Giao từ Warehouse' })
    expect(within(dialog).getByLabelText('Cân nặng (g)')).toHaveProperty('value', '500')
    expect(within(dialog).queryByRole('combobox', { name: /Phường, xã/ })).toBeNull()
    await within(dialog).findByText(/22\.000/)
    expect(api.sent('POST')).toEqual([
      {
        carrier: 'ghn',
        fulfillmentOrderId: 21,
        items: [{ fulfillmentOrderLineId: 31, quantity: 2 }],
        parcel: sentParcel,
      },
    ])

    // One of the two weighs half, unless staff put it on the scales.
    const quantity = within(dialog).getByRole('textbox', { name: 'Shirt, M' })
    await user.clear(quantity)
    await user.type(quantity, '1')
    expect(within(dialog).getByLabelText('Cân nặng (g)')).toHaveProperty('value', '250')
    await user.clear(within(dialog).getByLabelText('Cân nặng (g)'))
    await user.type(within(dialog).getByLabelText('Cân nặng (g)'), '700')
    await user.clear(quantity)
    await user.type(quantity, '2')
    await user.click(within(dialog).getByRole('button', { name: 'Tạo vận đơn GHN' }))

    await screen.findByText('Đã tạo vận đơn L1.')
    expect(api.sent('POST', '/v1/orders/1/waybills')).toEqual([
      {
        key: expect.any(String),
        carrier: 'ghn',
        fulfillmentOrderId: 21,
        items: [{ fulfillmentOrderLineId: 31, quantity: 2 }],
        parcel: { ...sentParcel, weight: 700 },
      },
    ])
    screen.getByText(/GHN: Chờ lấy hàng/)
    expect(screen.getByRole('link', { name: 'L1' }).getAttribute('href')).toBe(
      'https://ghn.example/?code=L1',
    )
  })

  it('has staff choose a ward that GHN does not have by that name', async () => {
    const user = userEvent.setup()
    const wards = [
      { id: 7, name: 'Xã Tân Thành', province: 'Tỉnh Tây Ninh' },
      { id: 8, name: 'Xã Tân Thạnh', province: 'Tỉnh Tây Ninh' },
    ]
    api.on['GET /v1/orders/1/carriers'] = () =>
      deliveredBy({ ...ghn, ward: null, byName: false, wards })
    await openApp('/orders/1')
    await user.click(await button('Giao hàng'))
    await screen.findByText(/GHN không có tên “Xã Tân Thanh, Tây Ninh”/)
    await user.click(await button('Tạo vận đơn GHN'))
    await screen.findByText('Chọn phường, xã.')
    expect(api.sent('POST')).toEqual([])
    await choose(user, screen.getByRole('combobox', { name: /Phường, xã/ }), 'Xã Tân Thạnh')
    await user.click(await button('Tạo vận đơn GHN'))
    await screen.findByText('Đã tạo vận đơn L1.')
    expect(api.sent('POST', '/v1/orders/1/waybills')).toMatchObject([{ parcel: { wardId: 8 } }])
  })

  it('leaves the order as it is when GHN refuses, and lets another carrier take it', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/waybills'] = () => problem(409, 'GHN không nhận: Số điện thoại sai')
    api.on['POST /v1/orders/1/fulfillments'] = () => booked
    await openApp('/orders/1')
    await user.click(await button('Giao hàng'))
    await user.click(await button('Tạo vận đơn GHN'))
    await screen.findByText('GHN không nhận: Số điện thoại sai')
    await choose(
      user,
      screen.getByRole('combobox', { name: 'Giao bằng' }),
      'Bên khác, tự nhập mã vận đơn',
    )
    expect(screen.queryByText('GHN không nhận: Số điện thoại sai')).toBeNull()
    await user.type(screen.getByLabelText('Đơn vị vận chuyển'), 'GHTK')
    await user.type(screen.getByLabelText('Mã vận đơn'), 'S1')
    await user.click(await button('Xác nhận đã gửi'))
    await screen.findByText('Đã xác nhận gửi hàng.')
    expect(api.sent('POST', '/v1/orders/1/fulfillments')).toMatchObject([
      { carrier: 'GHTK', trackingNumber: 'S1' },
    ])
  })

  it('prints and cancels a waybill, whose number only its carrier can change', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => booked
    api.on['POST /v1/orders/1/waybills/L1/label'] = () => ({
      url: 'https://print.example/L1',
      pdf: null,
    })
    api.on['POST /v1/orders/1/waybills/L1/cancel'] = () => ({
      ...booked,
      fulfillments: [
        { ...booked.fulfillments[0], carrier: 'GHN', trackingNumber: null, waybill: null },
      ],
    })
    const tab = {
      opener: window,
      location: { replace: vi.fn<(url: string) => void>() },
      close: vi.fn<() => void>(),
    }
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    await openApp('/orders/1')
    const actions = await button('Thao tác với #1001-F1')
    await user.click(actions)
    expect(screen.queryByText(/Shipper vẫn thu|đã đổi sau khi tạo/)).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Sửa vận đơn' })).toBeNull()
    await user.click(await screen.findByRole('menuitem', { name: 'In nhãn A5' }))
    await vi.waitFor(() =>
      expect(tab.location.replace).toHaveBeenCalledWith('https://print.example/L1'),
    )

    await user.click(actions)
    await user.click(await screen.findByRole('menuitem', { name: 'Hủy vận đơn' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Hủy vận đơn' }),
    )
    await screen.findByText('Đã hủy vận đơn L1.')

    // The parcel can get another one.
    await user.click(await button('Thao tác với #1001-F1'))
    await user.click(await screen.findByRole('menuitem', { name: 'Sửa vận đơn' }))
    await user.click(await button('Tạo vận đơn GHN'))
    await vi.waitFor(() =>
      expect(api.sent('POST', '/v1/orders/1/waybills')).toMatchObject([
        { fulfillmentId: 51, parcel: { cod: 330_000 } },
      ]),
    )
  })
})

it('says what the courier does not know about the order', async () => {
  const [sent] = booked.fulfillments
  api.on['GET /v1/orders/1'] = () => ({
    ...booked,
    balance: 0,
    fulfillments: [{ ...sent, waybill: { ...waybill, addressChanged: true } }],
  })
  await openApp('/orders/1')
  expect(
    await screen.findByText(/Shipper vẫn thu 330\.000 ₫, dù khách không còn nợ gì/),
  ).toBeTruthy()
  expect(screen.getByText(/Địa chỉ hoặc số điện thoại đã đổi sau khi tạo vận đơn/)).toBeTruthy()
})

describe('Shipping with GHTK', () => {
  const byGhtk = {
    ...waybill,
    carrier: 'ghtk',
    code: 'S1.A1.7',
    status: 'compensated',
    expectedAt: null,
  }
  const shipped: Order = {
    ...booked,
    fulfillments: [
      { ...booked.fulfillments[0], carrier: 'GHTK', trackingNumber: 'S1.A1.7', waybill: byGhtk },
    ],
  }
  beforeEach(() => {
    localStorage.clear()
    api.on['GET /v1/orders/1'] = () => cod
    api.on['GET /v1/orders/1/carriers'] = () => deliveredBy(ghn, ghtk)
    api.on['POST /v1/orders/1/waybills/preview'] = () => ({ fee: 30_400, expectedAt: null })
  })

  it('asks what GHTK wants to know, and offers it first the next time', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/waybills'] = () => shipped
    await openApp('/orders/1')
    await user.click(await button('Giao hàng'))
    const carrier = await screen.findByRole('combobox', { name: 'Giao bằng' })
    expect(carrier.textContent).toContain('GHN')
    await choose(user, carrier, 'Giao Hàng Tiết Kiệm (GHTK)')
    screen.getByText(/tài khoản thử của GHTK/)
    expect(screen.queryByLabelText('Dài (cm)')).toBeNull()
    // It wants to hear what the parcel is worth: two shirts.
    const value = screen.getByLabelText('Giá trị khai báo')
    expect(value).toHaveProperty('value', '300.000')
    await user.clear(value)
    await user.type(value, '0')
    await user.click(await button('Tạo vận đơn GHTK'))
    await screen.findByText('Nhập số tiền.')
    expect(api.sent('POST', '/v1/orders/1/waybills')).toEqual([])
    await user.clear(value)
    await user.type(value, '200000')
    await choose(user, screen.getByRole('combobox', { name: 'Vận chuyển bằng' }), 'Đường bay')
    await user.click(await button('Tạo vận đơn GHTK'))
    await screen.findByText('Đã tạo vận đơn S1.A1.7.')
    expect(api.sent('POST', '/v1/orders/1/waybills')).toMatchObject([
      {
        carrier: 'ghtk',
        parcel: { insurance: 200_000, transport: 'fly', inspection: 'KHONGCHOXEMHANG', wardId: 0 },
      },
    ])
    screen.getByText('GHTK: Mất hoặc hỏng, bên vận chuyển đền tiền')
    expect(screen.getByRole('link', { name: 'S1.A1.7' }).getAttribute('href')).toBe(
      'https://ghtk.example/S1.A1.7',
    )
    expect(lastCarrier()).toBe('GHTK')
  })

  it('opens a label that comes as a file', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => shipped
    api.on['POST /v1/orders/1/waybills/S1.A1.7/label'] = () => ({ url: '', pdf: btoa('%PDF') })
    const tab = { location: { replace: vi.fn<(url: string) => void>() } }
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    const files: Blob[] = []
    URL.createObjectURL = (file: Blob) => {
      files.push(file)
      return 'blob:label'
    }
    await openApp('/orders/1')
    await user.click(await button('Thao tác với #1001-F1'))
    expect(screen.queryByRole('menuitem', { name: /80 × 80/ })).toBeNull()
    await user.click(await screen.findByRole('menuitem', { name: 'In nhãn A6' }))
    await vi.waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith('blob:label'))
    expect(files[0].type).toBe('application/pdf')
    expect(files[0].size).toBe(4)
  })
})

it('takes carriers as the API describes them, also one that it no longer has', async () => {
  const user = userEvent.setup()
  const company = {
    ...companies[0],
    id: 'pigeons',
    name: 'Bồ Câu',
    fullName: 'Chuyển phát Bồ Câu',
    asksForSize: false,
    labelSizes: ['50x30', 'a7'],
    tracking: '',
  }
  api.on['GET /v1/carriers/companies'] = () => ({ items: [company] })
  api.on['GET /v1/orders/1'] = () => cod
  api.on['GET /v1/orders/1/carriers'] = () => deliveredBy({ ...ghn, carrier: 'pigeons' })
  api.on['POST /v1/orders/1/waybills/preview'] = () => ({ fee: 5_000, expectedAt: null })
  const [sent] = booked.fulfillments
  api.on['POST /v1/orders/1/waybills'] = () => ({
    ...booked,
    fulfillments: [
      { ...sent, carrier: 'Bồ Câu', waybill: { ...waybill, carrier: 'pigeons' } },
      { ...sent, id: 52, name: '#1001-F2', waybill: { ...waybill, carrier: 'owls', code: 'L2' } },
    ],
  })
  await openApp('/orders/1')
  await user.click(await button('Giao hàng'))
  expect((await screen.findByRole('combobox', { name: 'Giao bằng' })).textContent).toContain(
    'Chuyển phát Bồ Câu',
  )
  expect(screen.queryByLabelText('Dài (cm)')).toBeNull()
  await user.click(await button('Tạo vận đơn Bồ Câu'))
  await screen.findByText(/Bồ Câu: Chờ lấy hàng/)
  screen.getByText(/owls: Chờ lấy hàng/)
  expect(screen.queryByRole('link', { name: 'L1' })).toBeNull()
  await user.click(await button('Thao tác với #1001-F1'))
  await screen.findByRole('menuitem', { name: 'In nhãn 50 × 30 mm' })
  screen.getByRole('menuitem', { name: 'In nhãn A7' })
})

it('has couriers collect what their parcel costs', async () => {
  const user = userEvent.setup()
  // Two locations: the delivery fee goes with the first.
  const [first] = cod.fulfillmentOrders
  const second = { ...first, id: 22, locationId: 3, location: 'Shop', parcel: 2, due: 150_000 }
  api.on['GET /v1/orders/1'] = () => ({
    ...cod,
    fulfillmentOrders: [
      { ...first, due: 180_000, lines: [{ id: 31, lineId: 11, remaining: 2, worth: 150_000 }] },
      { ...second, lines: [{ id: 32, lineId: 11, remaining: 1, worth: 150_000 }] },
    ],
  })
  api.on['GET /v1/orders/1/carriers'] = () => deliveredBy({ ...ghn, locations: [2, 3] })
  await openApp('/orders/1')
  await user.click(await button('Giao hàng từ Warehouse'))
  const amount = await screen.findByLabelText('Thu hộ (COD)')
  expect(amount).toHaveProperty('value', '180.000')
  screen.getByText(/Kiện này 180\.000.*Cả đơn khách còn nợ 330\.000/)
  // Half of the products stay, with what they cost.
  const quantity = screen.getByRole('textbox', { name: 'Shirt, M' })
  await user.clear(quantity)
  await user.type(quantity, '1')
  expect(amount).toHaveProperty('value', '105.000')
})

it('warns when couriers collect too much', () => {
  const sent = (deliveryStatus: string, amount: number) => ({
    ...parcel,
    deliveryStatus,
    waybill: { ...waybill, cod: amount },
  })
  // Without what a courier has brought that isn't recorded yet.
  const way = (balance: number, ...fulfillments: Order['fulfillments']) =>
    codTooHigh({ ...cod, balance, fulfillments })
  expect(way(-330_000, sent('in_transit', 330_000))).toBeNull()
  expect(way(-30_000, sent('in_transit', 330_000))).toEqual({ cod: 330_000, owed: 30_000 })
  expect(way(0, sent('refused', 330_000))).toBeNull()
  expect(way(-330_000, sent('delivered', 100_000), sent('in_transit', 250_000))).toEqual({
    cod: 250_000,
    owed: 230_000,
  })
})

describe('Connecting a carrier', () => {
  const none: Connection = {
    carrier: 'ghn',
    available: true,
    reportTo: 'https://shop.example/carriers/ghn',
    connected: false,
    token: '',
    shopCode: '',
    test: false,
    inspection: 'CHOXEMHANGKHONGTHU',
    length: 20,
    width: 20,
    height: 10,
    pickups: [],
    problem: '',
    checkedAt: null,
  }
  const ghtkAccount: Connection = {
    ...none,
    carrier: 'ghtk',
    reportTo: 'https://shop.example/carriers/ghtk',
  }
  const connected: Connection = {
    ...none,
    connected: true,
    token: '••••1234',
    test: true,
    pickups: [{ locationId: 2, placeId: 885, name: 'Kho Cầu Giấy', address: '12 Trần Thái Tông' }],
  }
  beforeEach(() => {
    api.signedIn = staff(1, 'Ada', 'admin')
    api.on['GET /v1/shipping-zones'] = () => page([])
    api.on['GET /v1/locations'] = () =>
      page([{ id: 2, name: 'Warehouse', priority: 1, pickup: false }])
    api.on['GET /v1/carriers'] = () => ({ items: [none, ghtkAccount] })
  })

  it('asks for the token, then where to pick up', async () => {
    const user = userEvent.setup()
    let wrong = true
    api.on['POST /v1/carriers/ghn/places'] = () =>
      wrong
        ? problem(422, 'GHN không nhận token này.', { token: 'GHN không nhận token này.' })
        : {
            test: true,
            items: [{ id: 885, name: 'Kho Cầu Giấy', phone: '', address: '12 Trần Thái Tông' }],
          }
    api.on['PUT /v1/carriers/ghn'] = () => {
      api.on['GET /v1/carriers'] = () => ({ items: [connected, ghtkAccount] })
      return connected
    }
    await openApp('/shipping')
    await user.click(await button('Kết nối GHN'))
    const token = await screen.findByLabelText('Token API')
    await user.type(token, 'abc')
    await user.click(await button('Tiếp tục'))
    await vi.waitFor(() => expect(token).toHaveProperty('ariaInvalid', 'true'))
    wrong = false
    await user.click(await button('Tiếp tục'))

    await screen.findByText(/không ai tới lấy hàng/)
    await user.click(await button('Kết nối'))
    await screen.findByText('Đã kết nối với GHN.')
    expect(api.sent('PUT')).toEqual([
      {
        token: 'abc',
        shopCode: '',
        pickups: [{ locationId: 2, placeId: 885 }],
        inspection: 'CHOXEMHANGKHONGTHU',
        length: 20,
        width: 20,
        height: 10,
      },
    ])
    screen.getByText('Kho Cầu Giấy, 12 Trần Thái Tông')
    screen.getByText('••••1234')
  })

  it('asks for the shop code that GHTK wants', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/carriers/ghtk/places'] = () => ({ test: false, items: [] })
    await openApp('/shipping')
    await user.click(await button('Kết nối GHTK'))
    await user.type(await screen.findByLabelText('Token API'), 'abc')
    await user.click(await button('Tiếp tục'))
    await screen.findByText('Nhập mã shop.')
    await user.type(screen.getByLabelText('Mã shop'), ' S123 ')
    await user.click(await button('Tiếp tục'))
    await screen.findByText(/Hãy thêm ở trang của GHTK/)
    expect(api.sent('POST')).toEqual([{ token: 'abc', shopCode: 'S123' }])
    expect(screen.queryByLabelText('Dài (cm)')).toBeNull()
  })

  it('is only for people who can change the settings', async () => {
    api.signedIn = staff(7, 'Grace', 'viewer')
    await openApp('/shipping')
    await screen.findByText('Chưa có khu vực giao hàng')
    expect(screen.queryByText('Giao Hàng Nhanh (GHN)')).toBeNull()
  })
})

it('ships as before without a carrier', async () => {
  const user = userEvent.setup()
  api.on['GET /v1/orders/1/carriers'] = () => noOffers
  await openApp('/orders/1')
  await user.click(await button('Giao hàng'))
  await screen.findByLabelText('Mã vận đơn')
  expect(screen.queryByRole('combobox', { name: 'Giao bằng' })).toBeNull()
})
