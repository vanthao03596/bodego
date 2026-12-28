import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Customer } from '../features/customers/model'
import type { Order, OrderRow, Quote, SavedDraft, Settlement } from '../features/orders/model'
import type { Arrival, Draft, ReturnTerms } from '../features/orders/api'
import type { VariantRow } from '../features/products/model'
import { choose, fakeApi, openApp, problem, staff } from './app'

const order: Order = {
  id: 1,
  number: '#1001',
  createdAt: '2026-01-02T03:04:05Z',
  cancelledAt: null,
  cancelReason: null,
  closedAt: null,
  financialStatus: 'pending',
  fulfillmentStatus: 'unfulfilled',
  returnStatus: 'no_return',
  deliveryStatus: null,
  channelId: null,
  channel: null,
  staff: null,
  note: null,
  customerId: null,
  customerName: 'Mai',
  email: null,
  phone: '0900000000',
  shippingAddress: null,
  billingAddress: null,
  subtotal: 300_000,
  discountTotal: 0,
  shippingTotal: 30_000,
  taxTotal: 0,
  taxIncluded: true,
  total: 330_000,
  currentTotal: 330_000,
  paid: 0,
  refunded: 0,
  expected: 0,
  balance: -330_000,
  profit: null,
  lines: [
    {
      id: 11,
      productId: null,
      imageId: null,
      title: 'Shirt',
      variantTitle: 'M',
      sku: null,
      unitPrice: 150_000,
      unitCost: null,
      quantity: 2,
      removed: 0,
      returned: 0,
      discount: 0,
      tax: 0,
      properties: null,
    },
  ],
  shippingLines: [],
  discounts: [],
  fulfillmentOrders: [
    {
      id: 21,
      locationId: 2,
      location: 'Warehouse',
      deliveryMethod: 'shipping',
      status: 'open',
      lines: [{ id: 31, lineId: 11, quantity: 2, remaining: 2 }],
    },
  ],
  fulfillments: [],
  returns: [],
  transactions: [],
  events: [],
}

const openReturn: Order['returns'][number] = {
  id: 41,
  name: '#1001-R1',
  status: 'open',
  online: false,
  declineReason: null,
  shippingFee: 0,
  createdAt: '2026-01-04T00:00:00Z',
  closedAt: null,
  value: 0,
  exchangeSentAt: null,
  lines: [],
  exchange: [],
}

const noCounts = { shipping: 0, payment: 0, inTransit: 0, refund: 0, return: 0 }

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})
const quote: Quote = {
  subtotal: 300_000,
  discountTotal: 0,
  shippingTotal: 0,
  taxTotal: 0,
  taxIncluded: true,
  total: 300_000,
  lines: [{ variantId: 5, unitPrice: 150_000, discount: 0, available: 9 }],
  codes: [],
  shippingOptions: [],
  needsShipping: false,
  inStock: true,
}
const shirt: VariantRow = {
  id: 5,
  productId: 4,
  productTitle: 'Shirt',
  title: 'M',
  sku: 'S-M',
  price: 150_000,
  color: { hex: '#1a1a1a', hex2: null },
  tracked: true,
  imageId: null,
  available: 9,
}
const customer: Customer = {
  id: 1,
  firstName: 'Mai',
  lastName: null,
  email: null,
  phone: '+84900000000',
  state: 'guest',
  acceptsMarketing: false,
  createdAt: '2026-01-01T00:00:00Z',
  orderCount: 0,
  spent: 0,
  groupIds: [],
  addresses: [],
}
const button = (name: string) => screen.findByRole('button', { name })
/** Presses something in an order's menu. */
async function more(user: UserEvent, name: string) {
  await user.click(await button('Thao tác khác'))
  await user.click(await screen.findByRole('menuitem', { name }))
}

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/orders/1'] = () => order
  api.on['GET /v1/payment-gateway'] = () => ({ name: '' })
  api.on['GET /v1/channels'] = () => page([])
  api.on['GET /v1/locations'] = () => page([])
})

describe('an order', () => {
  it('gives a payment link when the shop has a gateway', async () => {
    const user = userEvent.setup()
    const url = 'https://shop.example/pay/abc'
    api.on['GET /v1/payment-gateway'] = () => ({ name: 'fake' })
    api.on['POST /v1/orders/1/payment-link'] = () => ({ url })
    await openApp('/orders/1')
    await user.click(await button('Link thanh toán'))
    const dialog = await screen.findByRole('dialog', { name: 'Link thanh toán' })
    expect(within(dialog).getByLabelText('Địa chỉ')).toHaveProperty('value', url)
    await user.click(within(dialog).getByRole('button', { name: 'Sao chép link' }))
    await screen.findByText('Đã sao chép link thanh toán.')
    expect(await navigator.clipboard.readText()).toBe(url)
  })

  it('has no payment link without a gateway', async () => {
    await openApp('/orders/1')
    await button('Giao hàng')
    await waitFor(() =>
      expect(api.requests.some(({ path }) => path === '/v1/payment-gateway')).toBe(true),
    )
    expect(screen.queryByRole('button', { name: 'Link thanh toán' })).toBeNull()
  })

  it('records a payment for what is still owed', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/payments'] = () => ({
      ...order,
      financialStatus: 'paid',
      paid: 330_000,
      balance: 0,
    })
    await openApp('/orders/1')
    await more(user, 'Ghi nhận thanh toán')
    const dialog = await screen.findByRole('dialog', { name: 'Ghi nhận thanh toán' })
    await choose(user, within(dialog).getByLabelText('Hình thức'), 'Chuyển khoản')
    await user.click(within(dialog).getByRole('button', { name: 'Ghi nhận thanh toán' }))

    await screen.findByText('Đã thanh toán')
    await user.click(await button('Thao tác khác'))
    expect(screen.queryByRole('menuitem', { name: 'Ghi nhận thanh toán' })).toBeNull()
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toEqual({
      key: expect.any(String),
      amount: 330_000,
      gateway: 'bank_transfer',
    })
  })

  it('ships part of it, and never more than there is', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/fulfillments'] = () => order
    await openApp('/orders/1')
    await user.click(await button('Giao hàng'))
    const quantity = await screen.findByRole('textbox', { name: 'Shirt, M' })
    const ship = await button('Xác nhận đã gửi')

    await user.clear(quantity)
    await user.type(quantity, '3')
    expect(ship).toHaveProperty('disabled', true)
    await user.clear(quantity)
    await user.type(quantity, '1')
    await user.click(ship)

    await screen.findByText('Đã xác nhận gửi hàng.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toMatchObject({
      fulfillmentOrderId: 21,
      items: [{ fulfillmentOrderLineId: 31, quantity: 1 }],
    })
  })

  it('says which emails the customer got, and which not', async () => {
    const email = (id: number, type: string, about: string) => ({
      id,
      type,
      actor: null,
      payload: { event: 1, about, to: 'mai@example.com' },
      createdAt: '2026-01-02T00:00:00Z',
    })
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      events: [
        email(3, 'order_email_failed', 'order_fulfillment_success'),
        email(2, 'order_email_sent', 'order_placed'),
      ],
    })
    await openApp('/orders/1')
    await screen.findByText('Đã gửi email xác nhận đơn tới mai@example.com')
    expect(screen.getByText(/^Không gửi/).textContent).toBe(
      'Không gửi được email báo đã gửi hàng tới mai@example.com',
    )
  })

  it('shows a viewer the order without the buttons', async () => {
    api.signedIn = staff(9, 'Vera', 'viewer')
    await openApp('/orders/1')
    await screen.findByRole('heading', { name: '#1001' })
    for (const name of ['Giao hàng', 'Thao tác khác', 'Sửa liên hệ, địa chỉ và ghi chú']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
  })
})

describe('the profit of an order', () => {
  const costs = (unitCost: number | null) => ({
    ...order,
    profit: { goods: 300_000, cost: unitCost && unitCost * 2 },
    lines: [{ ...order.lines[0], unitCost }],
  })

  it('is what the products leave after their cost', async () => {
    api.on['GET /v1/orders/1'] = () => costs(90_000)
    await openApp('/orders/1')
    const row = (await screen.findByText('Lãi gộp (40%)')).parentElement
    expect(row?.textContent).toContain('120.000')
    screen.getByText(/^Giá vốn 90\.000/)
  })

  it('leaves out the VAT that is part of the prices', async () => {
    api.on['GET /v1/orders/1'] = () => ({ ...costs(90_000), taxTotal: 30_000, taxIncluded: true })
    await openApp('/orders/1')
    const row = (await screen.findByText('Trong đó thuế VAT')).parentElement
    expect(row?.textContent).toContain('30.000')
    expect(row?.previousElementSibling?.textContent).toMatch(/^Tổng cộng330\.000/)
    screen.getByText(/hàng trả và VAT/)
  })

  it("isn't known without every cost", async () => {
    api.on['GET /v1/orders/1'] = () => costs(null)
    await openApp('/orders/1')
    await screen.findByText('Lãi của đơn')
    screen.getByText('Chưa có giá vốn')
    expect(screen.queryByText(/^Lãi gộp/)).toBeNull()
  })

  it('is left out for people who may not see costs', async () => {
    await openApp('/orders/1')
    await screen.findByText('Thanh toán')
    expect(screen.queryByText('Lãi của đơn')).toBeNull()
    expect(screen.queryByText(/giá vốn/i)).toBeNull()
  })
})

describe('the next step', () => {
  const main = () => screen.getByRole('button', { name: 'Thao tác khác' }).nextElementSibling

  it('is shipping, or first the money when the customer transfers it', async () => {
    const pending = { id: 1, kind: 'sale', status: 'pending', amount: 330_000, createdAt: '' }
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      transactions: [{ ...pending, gateway: 'bank_transfer', createdAt: order.createdAt }],
    })
    await openApp('/orders/1')
    await button('Ghi nhận thanh toán')
    expect(main()?.textContent).toBe('Ghi nhận thanh toán')
  })

  it('is archiving once everything is done', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => ({ ...order, fulfillmentOrders: [], balance: 0 })
    api.on['POST /v1/orders/1/archive'] = () => order
    await openApp('/orders/1')
    await user.click(await button('Lưu trữ'))
    await screen.findByText('Đã lưu trữ.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toEqual({ archived: true })
  })

  it('prints a packing slip with the money to collect', async () => {
    const user = userEvent.setup()
    const print = vi.fn<() => void>(() => {
      const slip = document.querySelector('.print-sheets')?.textContent
      expect(slip).toContain('#1001')
      expect(slip).toContain('Shirt, M')
      expect(slip).toMatch(/Khách còn phải trả: 330\.000/)
      window.dispatchEvent(new Event('afterprint'))
    })
    vi.stubGlobal('print', print)
    await openApp('/orders/1')
    await more(user, 'In phiếu giao hàng')
    await waitFor(() => expect(print).toHaveBeenCalledOnce())
    await waitFor(() => expect(document.querySelector('.print-sheets')).toBeNull())
  })
})

it('prints a packing slip in the language of the customers', async () => {
  const region = api.on['GET /v1/regional-settings'] as () => object
  api.on['GET /v1/regional-settings'] = () => ({ ...region(), language: 'en' })
  const print = vi.fn<() => string | null | undefined>(
    () => document.querySelector('.print-sheets')?.textContent,
  )
  vi.stubGlobal('print', print)
  await openApp('/orders/1')
  await more(userEvent.setup(), 'In phiếu giao hàng')
  await waitFor(() => expect(print).toHaveBeenCalledOnce())
  expect(print.mock.results[0].value).toMatch(/^Packing slipOrder #1001.*Still to pay: 330\.000/s)
})

describe('a parcel on its way', () => {
  const shipped = (deliveryStatus: string): Order => ({
    ...order,
    fulfillmentStatus: 'fulfilled',
    deliveryStatus,
    fulfillmentOrders: [],
    fulfillments: [
      {
        id: 51,
        name: '#1001-F1',
        carrier: 'GHN',
        trackingNumber: 'G1',
        createdAt: '2026-01-03T00:00:00Z',
        deliveryStatus,
        deliveryChangedAt: null,
        returnUntil: null,
        lines: [{ fulfillmentOrderLineId: 31, lineId: 11, quantity: 2, returnable: 2 }],
      },
    ],
  })
  const path = 'POST /v1/orders/1/fulfillments/51/delivery'

  it('arrives', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => shipped('in_transit')
    api.on[path] = () => shipped('delivered')
    await openApp('/orders/1')
    expect(await screen.findAllByText('Đang giao')).toHaveLength(2) // The order and the parcel.
    await user.click(await button('Khách đã nhận'))
    await screen.findByText('#1001-F1: khách đã nhận.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toEqual({
      status: 'delivered',
    })
    expect(screen.queryByRole('button', { name: 'Khách đã nhận' })).toBeNull()
  })

  it('is refused only after asking', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => shipped('in_transit')
    api.on[path] = () => shipped('refused')
    await openApp('/orders/1')
    await user.click(await button('Thao tác với #1001-F1'))
    await user.click(await screen.findByRole('menuitem', { name: 'Khách không nhận' }))
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Khách không nhận #1001-F1?',
    })
    expect(api.requests.some(({ method }) => method === 'POST')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Khách không nhận' }))
    await screen.findByText('#1001-F1: khách không nhận.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toEqual({
      status: 'refused',
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('that was refused is taken back before any money', async () => {
    api.on['GET /v1/orders/1'] = () => ({
      ...shipped('refused'),
      balance: -330_000,
      returns: [openReturn],
    })
    await openApp('/orders/1')
    expect(await button('Nhận hàng trả #1001-R1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ghi nhận thanh toán' })).toBeNull()
  })
})

describe('changes to a placed order', () => {
  beforeEach(() => {
    api.on['GET /v1/variants'] = () => page([shirt])
  })

  it('adds an item', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/items'] = () => order
    await openApp('/orders/1')
    await more(user, 'Thêm sản phẩm')
    const dialog = await screen.findByRole('dialog', { name: 'Thêm sản phẩm' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Thêm sản phẩm' }))
    await screen.findByText('Đã thêm sản phẩm.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toEqual({
      key: expect.any(String),
      variantId: 5,
      quantity: 1,
    })
  })

  it('sends only the details that changed', async () => {
    const user = userEvent.setup()
    api.on['PATCH /v1/orders/1'] = (body) => ({ ...order, ...(body as Partial<Order>) })
    await openApp('/orders/1')
    await user.click(await button('Sửa liên hệ, địa chỉ và ghi chú'))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Ghi chú'), 'Ring twice')
    await user.click(within(dialog).getByRole('button', { name: 'Lưu' }))
    expect(await screen.findByText('Ring twice')).toBeTruthy()
    expect(api.requests.find(({ method }) => method === 'PATCH')?.body).toEqual({
      note: 'Ring twice',
    })
  })

  it('approves a return that a customer asked for on the website', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      returns: [{ ...openReturn, status: 'requested', online: true }],
    })
    api.on['POST /v1/orders/1/returns/41/approve'] = () => ({ ...order, returns: [openReturn] })
    await openApp('/orders/1')
    await screen.findByText('Khách gửi từ trang bán hàng lúc 07:00 04/01/2026')
    expect(screen.queryByRole('button', { name: 'Nhận hàng' })).toBeNull()
    // Whoever declines it is told who reads the reason.
    await user.click(await button('Từ chối'))
    await screen.findByText('Khách đọc được lý do này ở trang đơn hàng.')
    await user.click(await button('Hủy'))
    await user.click(await button('Duyệt'))
    const dialog = await screen.findByRole('dialog', { name: 'Duyệt #1001-R1?' })
    const fee = within(dialog).getByRole('textbox', { name: 'Phí gửi trả khách chịu' })
    await user.clear(fee)
    await user.type(fee, '30000')
    await user.click(within(dialog).getByRole('button', { name: 'Duyệt' }))
    await button('Nhận hàng')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toEqual({
      shippingFee: 30_000,
    })
  })

  it('says so after everything is handed over', async () => {
    const user = userEvent.setup()
    const pickup = { ...order.fulfillmentOrders[0], deliveryMethod: 'pickup' }
    api.on['GET /v1/orders/1'] = () => ({ ...order, fulfillmentOrders: [pickup] })
    api.on['POST /v1/orders/1/fulfillments'] = () => ({
      ...order,
      fulfillmentOrders: [{ ...pickup, lines: [{ ...pickup.lines[0], remaining: 0 }] }],
    })
    await openApp('/orders/1')
    await screen.findByText('Chờ khách nhận tại Warehouse')
    await user.click(await button('Giao cho khách'))
    await user.click(await button('Xác nhận hoàn tất'))
    await screen.findByText('Đã xác nhận hoàn tất.')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('returns and exchanges', () => {
  const settlement: Settlement = {
    returned: 150_000,
    fees: 0,
    exchanged: 0,
    expected: 0,
    balance: 150_000,
  }
  const parcel = {
    id: 51,
    name: '#1001-F1',
    carrier: null,
    trackingNumber: null,
    createdAt: '2026-01-03T00:00:00Z',
    deliveryStatus: 'delivered',
    deliveryChangedAt: null,
    returnUntil: '2026-01-10T17:00:00Z',
    lines: [{ fulfillmentOrderLineId: 31, lineId: 11, quantity: 2, returnable: 2 }],
  }
  const lines = [{ ...order.lines[0], productId: 4, properties: { Note: 'For An' } }]
  const record: Order['returns'][number] = {
    ...openReturn,
    value: 300_000,
    lines: [
      {
        id: 61,
        lineId: 11,
        quantity: 2,
        received: 0,
        reason: 'too_small',
        note: null,
        restockingFee: 0,
      },
    ],
  }
  const exchanged: Order['returns'][number]['exchange'] = [
    {
      id: 71,
      variantId: 6,
      imageId: null,
      title: 'Shirt',
      variantTitle: 'L',
      sku: null,
      quantity: 2,
      unitPrice: 160_000,
      discount: 0,
      extraDiscount: 0,
      total: 320_000,
      keepsPrice: true,
      location: 'Warehouse',
    },
  ]
  const posted = (to: string) =>
    api.requests.find(({ method, path }) => method === 'POST' && path === to)?.body

  /** Opens the dialog on an order whose two shirts were delivered, and takes one back. */
  async function startReturn(user: UserEvent) {
    api.on['GET /v1/orders/1'] = () => ({ ...order, lines, fulfillments: [parcel] })
    api.on['GET /v1/variants'] = () => page([shirt, { ...shirt, id: 6, title: 'L', available: 3 }])
    api.on['POST /v1/orders/1/returns'] = () => order
    await openApp('/orders/1')
    await more(user, 'Trả hoặc đổi hàng')
    const dialog = await screen.findByRole('dialog', { name: 'Trả hoặc đổi hàng' })
    const quantity = within(dialog).getByRole('textbox', {
      name: 'Shirt, M, Ghi chú: For An (#1001-F1)',
    })
    await user.clear(quantity)
    await user.type(quantity, '1')
    return dialog
  }

  it('take a restocking fee off', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/returns/preview'] = () => settlement
    const dialog = await startReturn(user)
    // The last day is over, which stops only the customer.
    within(dialog).getByText(/đã hết hạn đổi trả ngày 10\/01\/2026/)
    const fee = within(dialog).getByLabelText('Phí nhập lại kho')
    await user.type(fee, 'ten')
    expect(fee).toHaveProperty('value', '')
    await user.type(fee, '15.000')
    await user.click(within(dialog).getByRole('button', { name: 'Tạo phiếu trả' }))
    await screen.findByText('Đã tạo phiếu trả hàng.')
    expect(posted('/v1/orders/1/returns')).toMatchObject({
      items: [{ fulfillmentId: 51, quantity: 1, restockingFee: 15_000 }],
      exchange: [],
    })
  })

  it('swap a product for another size, and say what it costs the customer', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/returns/preview'] = (body) =>
      (body as ReturnTerms).exchange.length > 0
        ? { ...settlement, exchanged: 160_000, balance: -10_000 }
        : settlement
    const dialog = await startReturn(user)
    await within(dialog).findByText('Cần hoàn cho khách')
    await choose(user, within(dialog).getByLabelText('Đổi sang'), 'L, còn 3')
    await within(dialog).findByText('Khách trả thêm')
    await user.type(within(dialog).getByLabelText('Giảm thêm cho hàng đổi'), '10.000')
    await user.click(within(dialog).getByRole('button', { name: 'Tạo phiếu đổi' }))
    await screen.findByText('Đã tạo phiếu đổi hàng.')
    expect(posted('/v1/orders/1/returns')).toMatchObject({
      items: [{ quantity: 1 }],
      exchange: [{ variantId: 6, quantity: 1, discount: 10_000 }],
    })
  })

  it('give money back in the same step, but only the amount that staff confirmed', async () => {
    const user = userEvent.setup()
    const shown = { ...order, lines, fulfillments: [parcel], returns: [record] }
    api.on['GET /v1/orders/1'] = () => shown
    api.on['GET /v1/locations'] = () =>
      page([
        { id: 1, name: 'Shop', priority: 0, pickup: true },
        { id: 2, name: 'Warehouse', priority: 1, pickup: false },
      ])
    api.on['POST /v1/orders/1/returns/41/receipts/preview'] = (body) => ({
      ...settlement,
      balance: (body as Arrival).items[0].quantity * 150_000,
    })
    api.on['POST /v1/orders/1/returns/41/receipts'] = () => shown
    await openApp('/orders/1')
    await user.click(await button('Nhận hàng'))
    const dialog = await screen.findByRole('dialog', { name: 'Nhận hàng #1001-R1' })
    await user.click(await within(dialog).findByLabelText(/^Đã trả 300.000/))

    const quantity = within(dialog).getByRole('textbox', { name: /^Shirt, M/ })
    await user.clear(quantity)
    await user.type(quantity, '1')
    const less = await within(dialog).findByLabelText(/^Đã trả 150.000/)
    expect(less.getAttribute('aria-checked')).toBe('false')
    await user.click(less)
    const submit = within(dialog).getByRole('button', { name: /ghi nhận hoàn tiền/ })
    await waitFor(() => expect(submit).toHaveProperty('disabled', false))
    await user.click(submit)
    await screen.findByText('Đã nhận hàng.')
    expect(posted('/v1/orders/1/returns/41/receipts')).toMatchObject({
      locationId: 2,
      items: [{ returnLineId: 61, quantity: 1, restock: true }],
      refund: 150_000,
    })
  })

  it('ask before letting go of what is held for the customer', async () => {
    const user = userEvent.setup()
    const held = { ...order, lines, returns: [{ ...record, exchange: exchanged }] }
    api.on['GET /v1/orders/1'] = () => held
    api.on['POST /v1/orders/1/returns/41/close'] = () => order
    await openApp('/orders/1')
    await screen.findByText('Khách trả thêm khi đổi xong')
    await user.click(await button('Không nhận thêm nữa'))
    const ask = await screen.findByRole('alertdialog')
    expect(posted('/v1/orders/1/returns/41/close')).toBeUndefined()
    await user.click(within(ask).getByRole('button', { name: 'Không nhận thêm nữa' }))
    await screen.findByText('Đã đóng #1001-R1.')
  })
})

describe('lists', () => {
  afterEach(() => vi.unstubAllGlobals())

  const row = (id: number, createdAt: string): OrderRow => ({
    id,
    number: `#100${id}`,
    createdAt,
    customer: 'Mai',
    phone: '+84901234567',
    financialStatus: 'paid',
    fulfillmentStatus: 'fulfilled',
    returnStatus: 'no_return',
    deliveryStatus: null,
    cancelledAt: null,
    closedAt: null,
    channel: 'Facebook',
    staff: null,
    city: 'Hà Nội',
    note: null,
    itemCount: 2,
    total: 330_000,
    balance: 0,
    profit: null,
  })

  it('open an order from anywhere in its row, but not while selecting text', async () => {
    api.on['GET /v1/orders'] = () => page([row(1, '2026-01-02T03:04:05Z')])
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    const cell = await screen.findByRole('cell', { name: /^Mai\s*0901234567$/ })

    window.getSelection()?.selectAllChildren(cell)
    fireEvent.click(cell)
    expect(router.state.location.pathname).toBe('/orders')

    window.getSelection()?.removeAllRanges()
    await user.click(cell)
    await screen.findByRole('heading', { name: '#1001' })
  })

  it('go to the next parcel on Enter, which a barcode scanner sends after each number', async () => {
    api.on['GET /v1/orders'] = () =>
      page([1, 2].map((id) => ({ ...row(id, order.createdAt), fulfillmentStatus: 'unfulfilled' })))
    api.on['POST /v1/orders/batch/shipments'] = () => ({
      results: [1, 2].map((orderId) => ({ orderId, error: null })),
    })
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Giao hàng (2)'))
    const dialog = await screen.findByRole('dialog', { name: 'Giao 2 đơn hàng' })
    await user.click(within(dialog).getByLabelText(/^Mã vận đơn #1001/))
    await user.keyboard('G1{Enter}')
    expect(api.requests.filter(({ method }) => method === 'POST')).toEqual([])
    expect(document.activeElement).toBe(within(dialog).getByLabelText(/^Mã vận đơn #1002/))
    await user.keyboard('G2{Enter}')
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', { name: 'Xác nhận đã gửi' }),
    )
    expect(api.requests.filter(({ method }) => method === 'POST')).toEqual([])
    await user.keyboard('{Enter}')
    await screen.findByText('Đã gửi 2 đơn.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toMatchObject({
      items: [
        { orderId: 1, trackingNumber: 'G1' },
        { orderId: 2, trackingNumber: 'G2' },
      ],
    })
  })

  it('mark the parcels of several orders as delivered', async () => {
    const user = userEvent.setup()
    const orders = [row(1, order.createdAt), row(2, order.createdAt), row(3, order.createdAt)]
    api.on['GET /v1/orders'] = () =>
      page(orders.map((one, i) => ({ ...one, deliveryStatus: i === 0 ? null : 'in_transit' })))
    api.on['POST /v1/orders/batch/deliveries'] = () => ({
      results: [2, 3].map((orderId) => ({ orderId, error: null })),
    })
    await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Khách đã nhận (2)'))
    await screen.findByText('Khách của 2 đơn đã nhận hàng.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toEqual({
      orderIds: [2, 3],
    })
  })

  describe('print the packing slips of the selected orders', () => {
    const ids = Array.from({ length: 130 }, (_, i) => 130 - i)
    const detail = (id: number): Order => ({ ...order, id, number: `#${id}` })
    const printed = vi.fn<() => Array<string | null>>(() =>
      [...document.querySelectorAll('.print-sheet h1 + p')].map(({ textContent }) => textContent),
    )
    const press = async () => {
      api.on['GET /v1/orders'] = () => page(ids.map((id) => row(id, order.createdAt)))
      const user = userEvent.setup()
      await openApp('/orders')
      await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
      const print = await button('In phiếu giao hàng')
      await user.click(print)
      return print
    }
    beforeEach(() => {
      printed.mockClear()
      vi.stubGlobal('print', printed)
    })

    it('in the order of the list, with few requests, and busy meanwhile', async () => {
      const asked: Array<Array<number>> = []
      let answer = () => {}
      const gate = new Promise<void>((resolve) => (answer = resolve))
      api.on['GET /v1/orders/details'] = async (_body, query) => {
        const part = query.getAll('ids').map(Number)
        asked.push(part)
        if (part.includes(130)) await gate // The first part answers last.
        return { items: part.map(detail) }
      }
      const print = await press()
      expect(print).toHaveProperty('disabled', true)
      expect(asked).toHaveLength(4)
      answer()
      await waitFor(() => expect(printed).toHaveBeenCalledOnce())
      expect(printed.mock.results[0].value).toEqual(ids.map((id) => `Đơn hàng #${id}`))
      expect(asked.map((part) => part.length)).toEqual([25, 25, 25, 25, 25, 5])
      expect(print).toHaveProperty('disabled', false)
    })

    it('or nothing at all when a part fails', async () => {
      api.on['GET /v1/orders/details'] = (_body, query) => {
        const part = query.getAll('ids').map(Number)
        return part.includes(1) ? problem(500, 'Hỏng rồi.') : { items: part.map(detail) }
      }
      const print = await press()
      await screen.findByText('Hỏng rồi.')
      expect(print).toHaveProperty('disabled', false)
      expect(document.querySelector('.print-sheets')).toBeNull()
      expect(printed).not.toHaveBeenCalled()
    })

    it('also from an API that only reads one at a time', async () => {
      api.on['GET /v1/orders/details'] = () => problem(422, 'validation failed')
      for (const id of ids) api.on[`GET /v1/orders/${id}`] = () => detail(id)
      await press()
      await waitFor(() => expect(printed).toHaveBeenCalledOnce())
      expect(printed.mock.results[0].value).toEqual(ids.map((id) => `Đơn hàng #${id}`))
    })
  })

  it('ship several orders at once and keep those that were refused', async () => {
    const waiting = (id: number, customer: string) => ({
      ...row(id, '2026-01-02T03:04:05Z'),
      customer,
      fulfillmentStatus: 'unfulfilled',
    })
    api.on['GET /v1/orders'] = () =>
      page([waiting(1, 'Mai'), waiting(2, 'An'), row(3, order.createdAt)])
    const answers = [[null, 'Không còn gì để giao.'], [null]]
    api.on['POST /v1/orders/batch/shipments'] = (body) => {
      const { items } = body as { items: Array<{ orderId: number }> }
      const errors = answers.shift() ?? []
      return { results: items.map(({ orderId }, i) => ({ orderId, error: errors[i] })) }
    }
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    expect(router.state.location.pathname).toBe('/orders')
    await screen.findByText('Đã chọn 3 đơn')
    await user.click(await button('Giao hàng (2)'))

    const dialog = await screen.findByRole('dialog', { name: 'Giao 2 đơn hàng' })
    await user.type(within(dialog).getByLabelText('Đơn vị vận chuyển'), 'GHN')
    await user.type(within(dialog).getByLabelText('Mã vận đơn #1001, Mai'), 'G1')
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận đã gửi' }))
    await within(dialog).findByText('Không còn gì để giao.')
    expect(within(dialog).queryByLabelText('Mã vận đơn #1001, Mai')).toBeNull()

    await user.click(within(dialog).getByRole('button', { name: 'Thử lại' }))
    await screen.findByText('Đã gửi 2 đơn.')
    expect(screen.queryByText('Đã chọn 3 đơn')).toBeNull()
    const sent = api.requests.filter(({ method }) => method === 'POST').map(({ body }) => body)
    expect(sent).toEqual([
      {
        key: expect.any(String),
        carrier: 'GHN',
        items: [
          { orderId: 1, trackingNumber: 'G1' },
          { orderId: 2, trackingNumber: '' },
        ],
      },
      { key: expect.any(String), carrier: 'GHN', items: [{ orderId: 2, trackingNumber: '' }] },
    ])
  })

  it('keep each tracking number with its order, after a paste and a refusal too', async () => {
    const waiting = [1, 2, 3, 4].map((id) => ({
      ...row(id, order.createdAt),
      fulfillmentStatus: 'unfulfilled',
    }))
    api.on['GET /v1/orders'] = () => page(waiting)
    const refused = new Map([
      [2, 'Không còn gì để giao.'],
      [4, 'Đơn đã hủy.'],
    ])
    api.on['POST /v1/orders/batch/shipments'] = (body) => ({
      results: (body as { items: Array<{ orderId: number }> }).items.map(({ orderId }) => ({
        orderId,
        error: refused.get(orderId) ?? null,
      })),
    })
    const user = userEvent.setup()
    await openApp('/orders')
    await user.click(await screen.findByRole('checkbox', { name: 'Chọn tất cả trên trang này' }))
    await user.click(await button('Giao hàng (4)'))
    const box = (id: number) => screen.getByLabelText<HTMLInputElement>(`Mã vận đơn #100${id}, Mai`)
    const sent = () =>
      api.requests
        .filter(({ method }) => method === 'POST')
        .map(({ body }) => body as { key: string; items: Array<unknown> })

    await screen.findByRole('dialog', { name: 'Giao 4 đơn hàng' })
    await user.click(box(1))
    await user.paste(' G1 ')
    await user.tab()
    expect(document.activeElement).toBe(box(2))
    await user.keyboard('G2')
    await user.type(box(4), 'G4')
    await user.type(box(2), '{Backspace}9')
    expect([1, 2, 3, 4].map((id) => box(id).value)).toEqual([' G1 ', 'G9', '', 'G4'])
    await user.click(await button('Xác nhận đã gửi'))

    // Those that worked leave, and the reasons are at the right orders.
    await screen.findByText('Không còn gì để giao.')
    expect(screen.queryByLabelText('Mã vận đơn #1001, Mai')).toBeNull()
    expect(box(2).closest('li')?.textContent).toContain('Không còn gì để giao.')
    expect(box(4).closest('li')?.textContent).toContain('Đơn đã hủy.')
    expect([box(2).value, box(4).value]).toEqual(['G9', 'G4'])

    refused.delete(2)
    await user.type(box(2), '0')
    expect(box(2).closest('li')?.textContent).toContain('Không còn gì để giao.')
    await user.click(await button('Thử lại'))
    await waitFor(() => expect(screen.queryByLabelText('Mã vận đơn #1002, Mai')).toBeNull())
    expect(box(4).closest('li')?.textContent).toContain('Đơn đã hủy.')
    expect(sent().map(({ items }) => items)).toEqual([
      [
        { orderId: 1, trackingNumber: 'G1' },
        { orderId: 2, trackingNumber: 'G9' },
        { orderId: 3, trackingNumber: '' },
        { orderId: 4, trackingNumber: 'G4' },
      ],
      [
        { orderId: 2, trackingNumber: 'G90' },
        { orderId: 4, trackingNumber: 'G4' },
      ],
    ])
    expect(sent()[1].key).toBe(sent()[0].key)

    // Opened again it starts empty.
    await user.click(await button('Đóng'))
    await user.click(await button('Giao hàng (4)'))
    await screen.findByRole('dialog', { name: 'Giao 4 đơn hàng' })
    expect([1, 2, 3, 4].map((id) => box(id).value)).toEqual(['', '', '', ''])
    expect(box(4).closest('li')?.textContent).not.toContain('Đơn đã hủy.')
  })

  it('show what is in an order, and go on to the next one from its page', async () => {
    api.on['GET /v1/orders'] = () => page([row(1, order.createdAt), row(2, order.createdAt)])
    api.on['GET /v1/orders/2'] = () => ({ ...order, id: 2, number: '#1002' })
    const user = userEvent.setup()
    const { router } = await openApp('/orders?financial=paid')
    await user.click(await button('Xem 2 sản phẩm của #1001'))
    const popover = await screen.findByRole('dialog', { name: 'Sản phẩm trong #1001' })
    await within(popover).findByText('Shirt, M')
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('link', { name: '#1001' }))
    expect(screen.queryByRole('link', { name: 'Đơn trước' })).toBeNull()
    await user.click(await screen.findByRole('link', { name: 'Đơn tiếp theo' }))
    await screen.findByRole('heading', { name: '#1002' })
    await user.click(await button('Quay lại'))
    await screen.findByRole('checkbox', { name: 'Chọn #1001' })
    expect(router.state.location.search).toMatchObject({ financial: 'paid' })
  })

  it('have a tab for each thing to do, with its number of orders', async () => {
    const asked: Array<string> = []
    api.on['GET /v1/orders/counts'] = () => ({ ...noCounts, shipping: 12, inTransit: 1200 })
    api.on['GET /v1/orders'] = (_body, query) => {
      asked.push(`${query.get('needs')} ${query.get('delivery')} ${query.get('financial')}`)
      return page([row(1, order.createdAt)])
    }
    const user = userEvent.setup()
    const { router } = await openApp('/orders?q=mai&financial=paid&sort=total&page=1')
    const tabs = within(
      await screen.findByRole('navigation', { name: 'Đơn hàng theo việc cần làm' }),
    )
    const open = () => tabs.getAllByRole('link', { current: true }).map((tab) => tab.textContent)
    expect(open()).toEqual(['Tất cả'])

    // A tab shows what its number counts, so the filters of the last one go.
    await user.click(await tabs.findByRole('link', { name: /Chờ giao\s*12/ }))
    await waitFor(() => expect(asked).toContain('shipping null null'))
    expect(router.state.location.search).toEqual({ needs: 'shipping', sort: 'total' })
    expect(open()).toEqual(['Chờ giao12'])

    await user.click(tabs.getByRole('link', { name: /Đang giao\s*1\.200/ }))
    await waitFor(() => expect(asked).toContain('null in_transit null'))
    expect(open()).toEqual(['Đang giao1.200'])
    expect(screen.queryByRole('link', { name: /^Bỏ lọc/ })).toBeNull()
  })

  it('show the filters that are on, and take them away one by one or all at once', async () => {
    api.on['GET /v1/orders'] = () => page([row(1, order.createdAt)])
    const user = userEvent.setup()
    const { router } = await openApp(
      '/orders?needs=payment&state=open&delivery=refused&from=2026-12-01&to=2026-12-25',
    )
    await screen.findByRole('link', { name: 'Bỏ lọc Ngày đặt: 01/12/2026 đến 25/12/2026' })
    await user.click(screen.getByRole('link', { name: 'Bỏ lọc Trạng thái: Đang mở' }))
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty('state'))
    expect(router.state.location.search).toMatchObject({ delivery: 'refused', from: '2026-12-01' })

    await user.click(await button('Thêm bộ lọc'))
    const popover = await screen.findByRole('dialog', { name: 'Bộ lọc' })
    await choose(user, within(popover).getByLabelText('Thanh toán'), 'Đã thanh toán')
    await screen.findByRole('link', { name: 'Bỏ lọc Thanh toán: Đã thanh toán' })
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('link', { name: 'Xóa bộ lọc' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: /^Bỏ lọc/ })).toBeNull())
    expect(router.state.location.search).toMatchObject({ needs: 'payment' })
  })

  it('are cards on a phone, with the filters behind a button', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('width'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    api.on['GET /v1/orders'] = () => page([row(1, order.createdAt)])
    const user = userEvent.setup()
    const { router } = await openApp('/orders?needs=payment')
    const cards = await screen.findByRole('list', { name: 'Đơn hàng' })
    expect(screen.queryByRole('table')).toBeNull()
    expect(cards.textContent).toContain('Mai')

    await user.click(await button('Bộ lọc'))
    const drawer = await screen.findByRole('dialog', { name: 'Bộ lọc' })
    await user.click(within(drawer).getByRole('link', { name: 'Đang mở' }))
    await user.click(await within(drawer).findByRole('button', { name: 'Xem kết quả' }))
    await button('Bộ lọc (1)')
    await choose(user, screen.getByLabelText('Sắp xếp'), 'Tổng cộng, giảm dần')
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({
        needs: 'payment',
        state: 'open',
        sort: 'total',
      }),
    )

    await user.click(within(screen.getByRole('list', { name: 'Đơn hàng' })).getByText('Mai'))
    await screen.findByRole('heading', { name: '#1001' })
  })

  it("start a customer's orders with the newest", async () => {
    let asked = ''
    api.on['GET /v1/customer-groups'] = () => page([])
    api.on['GET /v1/customers/1'] = () => customer
    api.on['GET /v1/orders'] = (_body, query) => {
      asked = `${query.get('customerId')} ${query.get('sort')} ${query.get('dir')}`
      return page([row(2, '2026-01-03T00:00:00Z'), row(1, '2026-01-02T00:00:00Z')])
    }
    await openApp('/customers/1')
    await screen.findByRole('link', { name: '#1002' })
    expect(asked).toBe('1 createdAt desc')
  })
})

describe('from any page', () => {
  it('Ctrl+K finds an order by the phone number of the customer', async () => {
    let asked: string | null = null
    api.on['GET /v1/products'] = () => page([])
    api.on['GET /v1/customers'] = () => page([])
    api.on['GET /v1/orders/counts'] = () => ({ ...noCounts, shipping: 12 })
    api.on['GET /v1/orders'] = (_body, query) => {
      asked = query.get('q')
      return page([
        {
          id: 1,
          number: '#1001',
          createdAt: order.createdAt,
          customer: 'Mai',
          phone: null,
          financialStatus: 'paid',
          fulfillmentStatus: 'fulfilled',
          returnStatus: 'no_return',
          deliveryStatus: null,
          cancelledAt: null,
          closedAt: null,
          channel: null,
          staff: null,
          city: null,
          note: null,
          itemCount: 2,
          total: 330_000,
          balance: 0,
          profit: null,
        } satisfies OrderRow,
      ])
    }
    const user = userEvent.setup()
    await openApp('/products')
    await screen.findByRole('link', { name: /12 đơn chờ giao/ })
    await user.keyboard('{Control>}k{/Control}')
    const box = await screen.findByRole('combobox', { name: 'Tìm đơn hàng, sản phẩm, khách hàng' })
    await user.type(box, 'ban hang')
    await screen.findByRole('option', { name: 'Kênh bán hàng' })
    await user.clear(box)
    await user.type(box, '0900 000 000')
    await screen.findByRole('option', { name: /#1001, Mai/ })
    expect(asked).toBe('0900 000 000')
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { name: '#1001' })
  })
})

it('skips the menu with the first Tab', async () => {
  api.on['GET /v1/orders'] = () => page([])
  const user = userEvent.setup()
  const { router } = await openApp('/orders?q=mai')
  await screen.findByRole('heading', { name: 'Đơn hàng' })
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Đến nội dung chính' }))
  await user.keyboard('{Enter}')
  expect(document.activeElement).toBe(screen.getByRole('main'))
  expect(router.state.location.href).toBe('/orders?q=mai')
})

describe('drafts', () => {
  const saved: SavedDraft = {
    id: '0b6f3f0a-6f0e-4b8e-9d0b-0a4c1f1f7a01',
    draft: true,
    customerId: null,
    customerName: '',
    email: '',
    phone: '0900000000',
    address: null,
    billingAddress: null,
    channelId: null,
    pickupLocationId: null,
    shippingMethodId: null,
    paymentMethod: 'cash',
    note: '',
    codes: [],
    lines: [
      {
        variantId: 5,
        productTitle: 'Shirt',
        variantTitle: 'M',
        quantity: 2,
        imageId: null,
        properties: { Name: 'Mai', Note: 'Gift wrap' },
      },
    ],
  }
  const path = `/v1/draft-orders/${saved.id}`
  const puts = () => api.requests.filter(({ method }) => method === 'PUT')

  it('go on where they were left', async () => {
    api.on[`GET ${path}`] = () => saved
    api.on[`PUT ${path}`] = () => quote
    await openApp(`/orders/new?draft=${saved.id}`)
    expect(await screen.findByLabelText('Số lượng Shirt, M')).toHaveProperty('value', '2')
    expect(screen.getByLabelText('Ghi chú cho Shirt, M')).toHaveProperty('value', 'Gift wrap')
    await screen.findByText(/^Đã lưu\. Bạn có thể/)
    expect(puts()).toHaveLength(1)
    expect(puts()[0].body).toMatchObject({
      phone: '0900000000',
      paymentMethod: 'cash',
      lines: [{ variantId: 5, quantity: 2, properties: { Name: 'Mai', Note: 'Gift wrap' } }],
    })
  })

  it('are deleted after asking', async () => {
    const user = userEvent.setup()
    api.on[`GET ${path}`] = () => saved
    api.on[`PUT ${path}`] = () => quote
    await openApp(`/orders/new?draft=${saved.id}`)
    await user.click(await button('Xóa'))
    expect(await screen.findByRole('alertdialog', { name: 'Xóa đơn nháp này?' })).toBeTruthy()
  })

  it("leave a customer's own cart alone and start from a copy", async () => {
    const user = userEvent.setup()
    api.on[`GET ${path}`] = () => ({ ...saved, draft: false })
    api.fallback = (method) => (method === 'PUT' ? quote : undefined)
    await openApp(`/orders/new?draft=${saved.id}`)
    await screen.findByRole('heading', { name: 'Giỏ hàng bỏ dở' })
    expect(await screen.findByLabelText('Số lượng Shirt, M')).toBeTruthy()
    expect(puts()).toHaveLength(0)
    await user.click(await button('Tạo đơn từ giỏ này'))
    await screen.findByText(/^Đã lưu\. Bạn có thể/)
    expect(puts()[0].path).toMatch(/^\/v1\/draft-orders\//)
    expect(puts()[0].path).not.toBe(path)
  })
})

describe('the address of a new order', () => {
  const lastDraft = () => api.requests.findLast(({ method }) => method === 'PUT')?.body
  const start = async (user: ReturnType<typeof userEvent.setup>) => {
    api.on['GET /v1/variants'] = () => page([shirt])
    api.fallback = (method) => (method === 'PUT' ? quote : undefined)
    await openApp('/orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
  }

  it('starts with a product, with its color in the list', async () => {
    const user = userEvent.setup()
    await start(user)
    await user.click(screen.getByRole('combobox', { name: 'Thêm sản phẩm' }))
    const option = await screen.findByRole('option', { name: /Shirt, M/ })
    expect(option.querySelector('[data-swatch="#1a1a1a"]')).toBeTruthy()
  })

  it("is read from the customer's message", async () => {
    const user = userEvent.setup()
    await start(user)
    await user.click(await button('Dán từ tin nhắn'))
    await user.click(await screen.findByLabelText('Tin nhắn của khách'))
    await user.paste('Nguyễn Thị Lan 0901 234 567\n12 Lê Lợi, P. Sài Gòn, TP.HCM')
    await user.click(await button('Điền địa chỉ'))
    await waitFor(() =>
      expect(lastDraft()).toMatchObject({
        phone: '0901234567',
        address: {
          last_name: 'Nguyễn Thị',
          first_name: 'Lan',
          phone: '0901234567',
          address1: '12 Lê Lợi',
          ward: 'Phường Sài Gòn',
          city: 'Hồ Chí Minh',
          country: 'VN',
        },
      }),
    )
  })

  it('gets its province from the ward', async () => {
    const user = userEvent.setup()
    await start(user)
    await user.type(screen.getByRole('combobox', { name: 'Phường, xã' }), 'ba dinh')
    await user.click(await screen.findByRole('option', { name: 'Phường Ba Đình, Hà Nội' }))
    expect(screen.getByLabelText('Phường, xã')).toHaveProperty('value', 'Phường Ba Đình')
    expect(screen.getByLabelText('Tỉnh, thành phố')).toHaveProperty('value', 'Hà Nội')
  })

  it('spells a known city in full', async () => {
    const user = userEvent.setup()
    await start(user)
    const city = screen.getByRole('combobox', { name: 'Tỉnh, thành phố' })
    await user.type(city, 'tp.hcm')
    await user.tab()
    expect(city).toHaveProperty('value', 'Hồ Chí Minh')
  })
})

describe('a new order', () => {
  it('is placed with the total that was on screen', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/variants'] = () => page([shirt])
    // The id in the path is made by the page.
    let placed: unknown
    api.fallback = (method, path, body) => {
      if (!path.startsWith('/v1/draft-orders/')) return undefined
      if (method === 'PUT') return quote
      placed = body
      return order
    }

    const { router } = await openApp('/orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    const quantity = screen.getByRole('textbox', { name: 'Số lượng Shirt, M' })
    await user.clear(quantity)
    await user.type(quantity, '2')
    await user.click(await button('Thêm ghi chú cho Shirt, M'))
    await user.type(screen.getByLabelText('Ghi chú cho Shirt, M'), 'For An')
    const place = await button('Đặt hàng')
    await screen.findByText('Để đặt hàng, còn cần số điện thoại hoặc email.')
    expect(place).toHaveProperty('disabled', true)
    await user.type(
      screen.getByLabelText('Số điện thoại', { selector: '[name=phone]' }),
      '0901234567',
    )
    await waitFor(() => expect(place).toHaveProperty('disabled', false))
    await user.click(place)

    await screen.findByRole('heading', { name: '#1001' })
    expect(router.state.location.pathname).toBe('/orders/1')
    expect(placed).toEqual({ total: 300_000 })
    expect(api.requests.findLast(({ method }) => method === 'PUT')?.body).toMatchObject({
      lines: [{ variantId: 5, quantity: 2, properties: { Note: 'For An' } }],
      address: null,
    })
  })

  const start = async (answer: (draft: Draft) => Quote) => {
    const user = userEvent.setup()
    api.on['GET /v1/variants'] = () => page([shirt])
    api.fallback = (method, _path, body) => (method === 'PUT' ? answer(body as Draft) : undefined)
    await openApp('/orders/new')
    const add = async () => {
      await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
      await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    }
    await add()
    return { user, add }
  }
  const lastDraft = () => api.requests.findLast(({ method }) => method === 'PUT')?.body as Draft

  it('counts a product that is added again, unless the first has a note', async () => {
    const { user, add } = await start(() => quote)
    await add()
    expect(screen.getByLabelText('Số lượng Shirt, M')).toHaveProperty('value', '2')
    await user.click(await button('Thêm ghi chú cho Shirt, M'))
    expect(document.activeElement).toBe(screen.getByLabelText('Ghi chú cho Shirt, M'))
    await user.keyboard('For An')
    await add()
    expect(screen.getAllByLabelText('Số lượng Shirt, M')).toHaveLength(2)
  })

  it('says which product runs short', async () => {
    const { user } = await start(({ lines }) => ({
      ...quote,
      inStock: lines[0].quantity <= 9,
    }))
    await screen.findByText(/, còn 9$/)
    const quantity = screen.getByLabelText('Số lượng Shirt, M')
    await user.type(quantity, '0')
    const warning = await screen.findByText('Không đủ hàng: chỉ còn 9 tại một địa điểm.')
    expect(quantity.getAttribute('aria-describedby')).toBe(warning.id)
    expect(screen.queryByText(/Không địa điểm nào có đủ/)).toBeNull()
  })

  it('says at once why the API refuses it', async () => {
    api.on['GET /v1/variants'] = () => page([shirt])
    api.fallback = (method, path) => {
      if (method === 'PUT') api.on[`PUT ${path}`] = () => problem(422, 'Tổng tiền quá lớn.')
      return method === 'PUT' ? quote : undefined
    }
    const user = userEvent.setup()
    await openApp('/orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    await screen.findByText(/^Đã lưu\. Bạn có thể/)
    await user.type(screen.getByLabelText('Số lượng Shirt, M'), '000')
    expect(await screen.findByText('Tổng tiền quá lớn.')).toBeTruthy()
  })

  it('says when no location has all the products', async () => {
    await start(() => ({ ...quote, inStock: false }))
    expect(await screen.findByText(/Không địa điểm nào có đủ tất cả sản phẩm này/)).toBeTruthy()
  })

  it('starts with the cheapest delivery and follows the products until staff choose', async () => {
    const { user } = await start(({ lines, shippingMethodId }) => {
      const many = lines[0].quantity > 1
      return {
        ...quote,
        shippingOptions: [
          { methodId: 1, name: 'Express', price: 50_000 },
          { methodId: 2, name: 'Standard', price: many ? 90_000 : 30_000 },
        ],
        needsShipping: shippingMethodId === null,
      }
    })
    await waitFor(() => expect(lastDraft().shippingMethodId).toBe(2))
    await screen.findByText('Để đặt hàng, còn cần số điện thoại hoặc email và địa chỉ giao hàng.')
    const quantity = screen.getByLabelText('Số lượng Shirt, M')
    await user.type(quantity, '2')
    await waitFor(() => expect(lastDraft().shippingMethodId).toBe(1))

    await user.click(screen.getByRole('radio', { name: /Standard/ }))
    await user.type(quantity, '3')
    await waitFor(() => expect(lastDraft().lines[0].quantity).toBe(123))
    await screen.findByText(/^Đã lưu/)
    expect(lastDraft().shippingMethodId).toBe(2)
  })
})

describe('an order that a customer has to get', () => {
  const home = {
    first_name: 'Mai',
    last_name: 'Lê',
    phone: '0901234567',
    address1: '1 Lê Lợi',
    ward: '',
    city: 'Huế',
    country: 'VN',
  }
  const mai: Customer = {
    id: 3,
    firstName: 'Mai',
    lastName: 'Lê',
    email: 'mai@example.com',
    phone: '+84901234567',
    state: 'guest',
    acceptsMarketing: false,
    createdAt: order.createdAt,
    orderCount: 0,
    spent: 0,
    groupIds: [],
    addresses: [home],
  }
  const patched = () => api.requests.findLast(({ method }) => method === 'PATCH')?.body

  it('needs a street and a city, not just a name', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/variants'] = () => page([shirt])
    api.fallback = (method) =>
      method === 'PUT'
        ? { ...quote, shippingOptions: [{ methodId: 1, name: 'Express', price: 1 }] }
        : undefined
    await openApp('/orders/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    await user.type(screen.getByLabelText('Email'), 'a@example.com')
    await user.type(screen.getByLabelText('Tên'), 'Mai')
    await screen.findByText('Để đặt hàng, còn cần địa chỉ và tỉnh, thành phố.')
    await user.type(screen.getByLabelText('Địa chỉ'), '1 Lê Lợi')
    await screen.findByText('Để đặt hàng, còn cần tỉnh, thành phố.')
    expect(await button('Đặt hàng')).toHaveProperty('disabled', true)
    await user.type(screen.getByRole('combobox', { name: 'Tỉnh, thành phố' }), 'Huế')
    await waitFor(async () => expect(await button('Đặt hàng')).toHaveProperty('disabled', false))
  })

  it('forgets a customer who was picked by mistake, but not what was typed', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/customers'] = () =>
      page([{ ...mai, name: 'Lê Mai', phone: mai.phone, email: mai.email }])
    api.on['GET /v1/customers/3'] = () => mai
    await openApp('/orders/new')
    const value = (label: string, selector?: string) =>
      screen.getByLabelText<HTMLInputElement>(label, { selector }).value
    const pick = async () => {
      await user.click(await screen.findByRole('combobox', { name: /Khách hàng có sẵn/ }))
      await user.click(await screen.findByRole('option', { name: /Lê Mai/ }))
      await waitFor(() => expect(value('Địa chỉ')).toBe('1 Lê Lợi'))
    }
    await pick()
    expect(value('Email')).toBe('mai@example.com')
    await user.click(await button('Bỏ Lê Mai'))
    expect([value('Email'), value('Số điện thoại', '[name=phone]'), value('Địa chỉ')]).toEqual([
      '',
      '',
      '',
    ])
    expect(value('Tên')).toBe('')

    await pick()
    await user.clear(screen.getByLabelText('Email'))
    await user.type(screen.getByLabelText('Email'), 'other@example.com')
    await user.clear(screen.getByLabelText('Địa chỉ'))
    await user.type(screen.getByLabelText('Địa chỉ'), '2 Lê Lợi')
    await user.click(await button('Bỏ Lê Mai'))
    expect([value('Email'), value('Địa chỉ'), value('Tên')]).toEqual([
      'other@example.com',
      '2 Lê Lợi',
      '',
    ])
  })

  it('gets a corrected address checked, and the same one for the bill', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/orders/1'] = () => ({ ...order, shippingAddress: home, billingAddress: home })
    api.on['PATCH /v1/orders/1'] = (body) => ({ ...order, ...(body as Partial<Order>) })
    await openApp('/orders/1')
    await user.click(await button('Sửa liên hệ, địa chỉ và ghi chú'))
    const dialog = within(await screen.findByRole('dialog'))
    expect(
      dialog
        .getByRole('checkbox', { name: 'Địa chỉ thanh toán khác' })
        .getAttribute('aria-checked'),
    ).toBe('false')
    const phone = dialog.getByLabelText('Số điện thoại nhận hàng')
    await user.clear(dialog.getByLabelText('Địa chỉ'))
    await user.clear(phone)
    await user.type(phone, 'abcxyz')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await dialog.findByText('Nhập số điện thoại, ví dụ 0901 234 567.')
    await user.clear(phone)
    await user.type(phone, '0901 234 568')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await dialog.findByText('Nhập số nhà và tên đường.')
    expect(patched()).toBeUndefined()

    await user.type(dialog.getByLabelText('Địa chỉ'), '2 Lê Lợi')
    await user.click(dialog.getByRole('button', { name: 'Lưu' }))
    await screen.findByText('Đã lưu thay đổi.')
    const unused = { address2: '', state: '', postcode: '' }
    const corrected = { ...home, ...unused, address1: '2 Lê Lợi', phone: '0901 234 568' }
    expect(patched()).toEqual({ shippingAddress: corrected, billingAddress: corrected })
  })

  it("can't be archived before it's shipped", async () => {
    const user = userEvent.setup()
    await openApp('/orders/1')
    await user.click(await button('Thao tác khác'))
    await screen.findByRole('menuitem', { name: 'In phiếu giao hàng' })
    expect(screen.queryByRole('menuitem', { name: 'Lưu trữ' })).toBeNull()
  })
})
