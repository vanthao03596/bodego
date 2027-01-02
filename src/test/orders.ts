import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'

import type { Draft } from '../features/orders/api'
import type { Customer } from '../features/customers/model'
import type { DeliveryOptions } from '../features/carriers/api'
import type { Order, OrderRow, Quote } from '../features/orders/model'
import type { VariantRow } from '../features/products/model'
import { button, fakeApi, openApp, page, staff } from './app'

export const order: Order = {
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
  language: 'vi',
  shippingAddress: null,
  billingAddress: null,
  subtotal: 300_000,
  shippingTotal: 30_000,
  taxTotal: 0,
  taxIncluded: true,
  total: 330_000,
  currentTotal: 330_000,
  paid: 0,
  refunded: 0,
  expected: 0,
  balance: -330_000,
  arrivedDue: 0,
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
      discount: 0,
      unitCost: null,
      quantity: 2,
      removed: 0,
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
      movable: true,
      parcel: 1,
      due: 330_000,
      lines: [{ id: 31, lineId: 11, remaining: 2, worth: 300_000 }],
      coming: [],
    },
  ],
  fulfillments: [],
  returns: [],
  transactions: [],
  events: [],
}

/** The same order with a hat that ships from another location, all of it to be paid on delivery. */
export const inTwoParcels: Order = {
  ...order,
  subtotal: 400_000,
  total: 430_000,
  currentTotal: 430_000,
  balance: -430_000,
  lines: [
    ...order.lines,
    {
      ...order.lines[0],
      id: 12,
      title: 'Hat',
      variantTitle: null,
      unitPrice: 100_000,
      quantity: 1,
    },
  ],
  fulfillmentOrders: [
    ...order.fulfillmentOrders,
    {
      ...order.fulfillmentOrders[0],
      id: 22,
      locationId: 3,
      location: 'Shop',
      parcel: 2,
      due: 100_000,
      lines: [{ id: 32, lineId: 12, remaining: 1, worth: 100_000 }],
    },
  ],
  transactions: [
    {
      id: 1,
      kind: 'sale',
      status: 'pending',
      gateway: 'cod',
      amount: 430_000,
      createdAt: order.createdAt,
    },
  ],
}

/** An order as the list shows it: paid and shipped. */
export const orderRow = (id: number): OrderRow => ({
  id,
  number: `#100${id}`,
  createdAt: '2026-01-02T03:04:05Z',
  customer: 'Mai',
  phone: '+84901234567',
  financialStatus: 'paid',
  fulfillmentStatus: 'fulfilled',
  returnStatus: 'no_return',
  deliveryStatus: null,
  gateway: 'cod',
  cancelledAt: null,
  closedAt: null,
  channel: 'Facebook',
  staff: null,
  city: 'Hà Nội',
  note: null,
  itemCount: 2,
  total: 330_000,
  balance: 0,
  arrivedDue: 0,
  profit: null,
})

export const parcel: Order['fulfillments'][number] = {
  id: 51,
  name: '#1001-F1',
  carrier: 'GHN',
  trackingNumber: 'G1',
  createdAt: '2026-01-03T00:00:00Z',
  deliveryStatus: 'delivered',
  parcel: 1,
  due: 0,
  waybill: null,
  returnUntil: '2026-01-10T17:00:00Z',
  cancellable: false,
  lines: [{ fulfillmentOrderLineId: 31, lineId: 11, quantity: 2, returnable: 2, returned: 0 }],
}

export const openReturn: Order['returns'][number] = {
  id: 41,
  name: '#1001-R1',
  status: 'open',
  online: false,
  declineReason: null,
  shippingFee: 0,
  createdAt: '2026-01-04T00:00:00Z',
  value: 0,
  exchangeSentAt: null,
  lines: [],
  exchange: [],
}

/** The shop hasn't connected a carrier. */
export const noOffers: DeliveryOptions = { offers: [], weights: [] }

export const noCounts = { shipping: 0, payment: 0, inTransit: 0, refund: 0, return: 0 }

export const quote: Quote = {
  subtotal: 300_000,
  discountTotal: 0,
  manualTotal: 0,
  shippingTotal: 0,
  taxTotal: 0,
  taxIncluded: true,
  total: 300_000,
  lines: [{ variantId: 5, unitPrice: 150_000, discount: 0, available: 9 }],
  codes: [],
  shippingOptions: [],
  needsShipping: false,
  oneLocation: true,
}
export const shirt: VariantRow = {
  id: 5,
  productId: 4,
  productTitle: 'Shirt',
  title: 'M',
  price: 150_000,
  color: { hex: '#1a1a1a', hex2: null },
  tracked: true,
  imageId: null,
  available: 9,
}
export const customer: Customer = {
  id: 1,
  firstName: 'Mai',
  lastName: null,
  email: null,
  phone: '+84900000000',
  language: null,
  state: 'guest',
  acceptsMarketing: false,
  createdAt: '2026-01-01T00:00:00Z',
  orderCount: 0,
  spent: 0,
  groupIds: [],
  addresses: [],
}
/** Presses something in an order's menu. */
export async function more(user: UserEvent, name: string) {
  await user.click(await button('Thao tác khác'))
  await user.click(await screen.findByRole('menuitem', { name }))
}

/** An API with one order, #1001, for someone who may edit orders. */
export function ordersApi() {
  const api = fakeApi()
  api.on['GET /v1/orders/1/carriers'] = () => noOffers
  api.on['GET /v1/orders/1/moves'] = () => ({ items: [] })
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/orders/1'] = () => order
  api.on['GET /v1/locations'] = () => page([])
  return api
}

/** Starts an order with a shirt in it. `answer` is what saving its draft gives. */
export async function newOrder(
  api: ReturnType<typeof ordersApi>,
  answer: (draft: Draft, path: string) => unknown = () => quote,
) {
  const user = userEvent.setup()
  api.on['GET /v1/variants'] = () => page([shirt])
  api.fallback = (method, path, body) =>
    method === 'PUT' ? answer(body as Draft, path) : undefined
  const { router } = await openApp('/orders/new')
  const add = async () => {
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Shirt, M/ }))
  }
  await add()
  return { user, router, add }
}
