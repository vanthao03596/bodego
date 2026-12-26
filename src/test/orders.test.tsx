import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { Order, Quote } from '../features/orders/model'
import { fakeApi, openApp, staff } from './app'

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
  channel: null,
  note: null,
  customerId: null,
  customerName: 'Mai',
  email: null,
  phone: '0900000000',
  shippingAddress: null,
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

const button = (name: string) => screen.findByRole('button', { name })

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/orders/1'] = () => order
  api.on['GET /v1/payment-gateway'] = () => ({ name: '' })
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
    await user.selectOptions(within(dialog).getByLabelText('Paid by'), 'Bank transfer')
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

describe('a new order', () => {
  it('is placed with the total that was on screen', async () => {
    const user = userEvent.setup()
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
    api.on['GET /v1/variants'] = () => ({
      items: [
        {
          id: 5,
          productId: 4,
          productTitle: 'Shirt',
          title: 'M',
          sku: 'S-M',
          price: 150_000,
          tracked: true,
          available: 9,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
      pageCount: 1,
    })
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
    const place = await button('Place order')
    await waitFor(() => expect(place).toHaveProperty('disabled', false))
    await user.click(place)

    await screen.findByRole('heading', { name: '#1001' })
    expect(router.state.location.pathname).toBe('/orders/1')
    expect(placed).toEqual({ total: 300_000 })
    expect(api.requests.findLast(({ method }) => method === 'PUT')?.body).toMatchObject({
      lines: [{ variantId: 5, quantity: 2 }],
      address: null,
    })
  })
})
