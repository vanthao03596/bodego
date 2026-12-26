import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { Customer } from '../features/customers/model'
import type { Order, OrderRow, Quote, SavedDraft } from '../features/orders/model'
import type { VariantRow } from '../features/products/model'
import { choose, fakeApi, openApp, staff } from './app'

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
  channelId: null,
  channel: null,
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
  total: 330_000,
  currentTotal: 330_000,
  paid: 0,
  refunded: 0,
  balance: -330_000,
  lines: [
    {
      id: 11,
      productId: null,
      title: 'Shirt',
      variantTitle: 'M',
      sku: null,
      unitPrice: 150_000,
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
  total: 300_000,
  lines: [{ variantId: 5, unitPrice: 150_000, discount: 0 }],
  codes: [],
  shippingOptions: [],
  needsShipping: false,
}
const shirt: VariantRow = {
  id: 5,
  productId: 4,
  productTitle: 'Shirt',
  title: 'M',
  sku: 'S-M',
  price: 150_000,
  tracked: true,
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
    await user.click(await button('Payment link'))
    const dialog = await screen.findByRole('dialog', { name: 'Payment link' })
    expect(within(dialog).getByLabelText('Address')).toHaveProperty('value', url)
    await user.click(within(dialog).getByRole('button', { name: 'Copy link' }))
    await screen.findByText('Copied the payment link.')
    expect(await navigator.clipboard.readText()).toBe(url)
  })

  it('has no payment link without a gateway', async () => {
    await openApp('/orders/1')
    await button('Record payment')
    await waitFor(() =>
      expect(api.requests.some(({ path }) => path === '/v1/payment-gateway')).toBe(true),
    )
    expect(screen.queryByRole('button', { name: 'Payment link' })).toBeNull()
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
    await user.click(await button('Record payment'))
    const dialog = await screen.findByRole('dialog', { name: 'Record a payment' })
    await choose(user, within(dialog).getByLabelText('Paid by'), 'Bank transfer')
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))

    await screen.findByText('Paid')
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull()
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
    await user.click(await button('Ship'))
    const quantity = await screen.findByRole('textbox', { name: 'Shirt, M' })
    const ship = await button('Mark as shipped')

    await user.clear(quantity)
    await user.type(quantity, '3')
    expect(ship).toHaveProperty('disabled', true)
    await user.clear(quantity)
    await user.type(quantity, '1')
    await user.click(ship)

    await screen.findByText('Marked as shipped.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toMatchObject({
      fulfillmentOrderId: 21,
      items: [{ fulfillmentOrderLineId: 31, quantity: 1 }],
    })
  })

  it('shows a viewer the order without the buttons', async () => {
    api.signedIn = staff(9, 'Vera', 'viewer')
    await openApp('/orders/1')
    await screen.findByRole('heading', { name: '#1001' })
    for (const name of ['Record payment', 'Ship', 'Cancel order', 'Archive']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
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
    await user.click(await button('Add item'))
    const dialog = await screen.findByRole('dialog', { name: 'Add an item' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Product' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Add item' }))
    await screen.findByText('Added the item.')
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
    await user.click(await button('Edit contact, address and note'))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Note'), 'Ring twice')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Ring twice')).toBeTruthy()
    expect(api.requests.find(({ method }) => method === 'PATCH')?.body).toEqual({
      note: 'Ring twice',
    })
  })

  it('approves a return that a customer asked for', async () => {
    const user = userEvent.setup()
    const asked = {
      id: 41,
      name: '#1001-R1',
      status: 'requested',
      declineReason: null,
      shippingFee: 0,
      createdAt: '2026-01-03T00:00:00Z',
      closedAt: null,
      lines: [],
    }
    api.on['GET /v1/orders/1'] = () => ({ ...order, returns: [asked] })
    api.on['POST /v1/orders/1/returns/41/approve'] = () => ({
      ...order,
      returns: [{ ...asked, status: 'open' }],
    })
    await openApp('/orders/1')
    await button('Decline')
    expect(screen.queryByRole('button', { name: 'Receive' })).toBeNull()
    await user.click(await button('Approve'))
    await button('Receive')
  })

  it('takes a restocking fee off a return', async () => {
    const user = userEvent.setup()
    const parcel = {
      id: 51,
      name: '#1001-F1',
      carrier: null,
      trackingNumber: null,
      createdAt: '2026-01-03T00:00:00Z',
      lines: [{ fulfillmentOrderLineId: 31, lineId: 11, quantity: 2, returnable: 2 }],
    }
    const lines = [{ ...order.lines[0], properties: { Note: 'For An' } }]
    api.on['GET /v1/orders/1'] = () => ({ ...order, lines, fulfillments: [parcel] })
    api.on['POST /v1/orders/1/returns'] = () => order
    await openApp('/orders/1')
    await user.click(await button('Return items'))
    const dialog = await screen.findByRole('dialog', { name: 'Start a return' })
    const start = within(dialog).getByRole('button', { name: 'Start return' })
    const quantity = within(dialog).getByRole('textbox', {
      name: 'Shirt, M, Note: For An (#1001-F1)',
    })
    await user.clear(quantity)
    await user.type(quantity, '1')
    const fee = within(dialog).getByLabelText('Restocking fee')
    await user.type(fee, 'ten')
    expect(start).toHaveProperty('disabled', true)
    await user.clear(fee)
    await user.type(fee, '15,000')
    await user.click(start)
    await screen.findByText('Started a return.')
    expect(api.requests.find(({ method }) => method === 'POST')?.body).toMatchObject({
      items: [{ fulfillmentId: 51, quantity: 1, restockingFee: 15_000 }],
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
    await screen.findByText('To be collected at Warehouse')
    await user.click(await button('Hand over'))
    await user.click(await button('Mark as done'))
    await screen.findByText('Marked as done.')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('lists', () => {
  const row = (id: number, createdAt: string): OrderRow => ({
    id,
    number: `#100${id}`,
    createdAt,
    customer: 'Mai',
    financialStatus: 'paid',
    fulfillmentStatus: 'fulfilled',
    returnStatus: 'no_return',
    cancelledAt: null,
    closedAt: null,
    itemCount: 2,
    total: 330_000,
    balance: 0,
  })

  it('open an order from anywhere in its row, but not while selecting text', async () => {
    api.on['GET /v1/orders'] = () => page([row(1, '2026-01-02T03:04:05Z')])
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    const cell = await screen.findByRole('cell', { name: 'Mai' })

    window.getSelection()?.selectAllChildren(cell)
    fireEvent.click(cell)
    expect(router.state.location.pathname).toBe('/orders')

    window.getSelection()?.removeAllRanges()
    await user.click(cell)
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

it('skips the menu with the first Tab', async () => {
  api.on['GET /v1/orders'] = () => page([])
  const user = userEvent.setup()
  const { router } = await openApp('/orders?q=mai')
  await screen.findByRole('heading', { name: 'Orders' })
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Skip to content' }))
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
    expect(await screen.findByLabelText('Quantity of Shirt, M')).toHaveProperty('value', '2')
    expect(screen.getByLabelText('Note for Shirt, M')).toHaveProperty('value', 'Gift wrap')
    await screen.findByText(/^Saved\. You can/)
    expect(puts()).toHaveLength(1)
    expect(puts()[0].body).toMatchObject({
      phone: '0900000000',
      paymentMethod: 'cash',
      lines: [{ variantId: 5, quantity: 2, properties: { Name: 'Mai', Note: 'Gift wrap' } }],
    })
  })

  it("leave a customer's own cart alone and start from a copy", async () => {
    const user = userEvent.setup()
    api.on[`GET ${path}`] = () => ({ ...saved, draft: false })
    api.fallback = (method) => (method === 'PUT' ? quote : undefined)
    await openApp(`/orders/new?draft=${saved.id}`)
    await screen.findByRole('heading', { name: 'Abandoned cart' })
    expect(await screen.findByLabelText('Quantity of Shirt, M')).toBeTruthy()
    expect(puts()).toHaveLength(0)
    await user.click(await button('Start an order from it'))
    await screen.findByText(/^Saved\. You can/)
    expect(puts()[0].path).toMatch(/^\/v1\/draft-orders\//)
    expect(puts()[0].path).not.toBe(path)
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
    await user.click(await screen.findByRole('combobox', { name: 'Add a product' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
    const quantity = screen.getByRole('textbox', { name: 'Quantity of Shirt, M' })
    await user.clear(quantity)
    await user.type(quantity, '2')
    await user.type(screen.getByLabelText('Note for Shirt, M'), 'For An')
    const place = await button('Place order')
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
})
