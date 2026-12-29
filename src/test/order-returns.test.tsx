import { act, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { Order, Settlement } from '../features/orders/model'
import type { Arrival, ReturnTerms } from '../features/orders/api'
import { choose, openApp } from './app'
import { button, more, openReturn, order, ordersApi, page, shirt } from './orders'

let api: ReturnType<typeof ordersApi>
beforeEach(() => {
  api = ordersApi()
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
  async function startReturn(user: UserEvent, shown = { ...order, lines, fulfillments: [parcel] }) {
    api.on['GET /v1/orders/1'] = () => shown
    // A product can have more variants than fit on one page.
    const large = { ...shirt, id: 6, title: 'L', available: 3 }
    api.on['GET /v1/variants'] = (_body, query) => ({
      ...page([query.get('page') === '2' ? large : shirt]),
      total: 101,
      pageCount: 2,
    })
    api.on['POST /v1/orders/1/returns'] = () => order
    const { queryClient } = await openApp('/orders/1')
    await more(user, 'Trả hoặc đổi hàng')
    const dialog = await screen.findByRole('dialog', { name: 'Trả hoặc đổi hàng' })
    const quantity = within(dialog).getByRole('textbox', {
      name: 'Shirt, M, Ghi chú: For An (#1001-F1)',
    })
    await user.clear(quantity)
    await user.type(quantity, '1')
    return { dialog, queryClient }
  }

  it('take a restocking fee off', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/returns/preview'] = () => settlement
    const { dialog } = await startReturn(user)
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
    const { dialog } = await startReturn(user)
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

  it('keep what is filled in with its product when the order changes meanwhile', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/orders/1/returns/preview'] = () => settlement
    const [mine] = parcel.lines
    const trousers = { ...mine, fulfillmentOrderLineId: 32, lineId: 12 }
    const shown = {
      ...order,
      lines: [...lines, { ...lines[0], id: 12, title: 'Trousers' }],
      fulfillments: [{ ...parcel, lines: [mine, trousers] }],
    }
    const { dialog, queryClient } = await startReturn(user, shown)
    // Someone else takes the shirts back.
    api.on['GET /v1/orders/1'] = () => ({
      ...shown,
      fulfillments: [{ ...parcel, lines: [{ ...mine, returnable: 0 }, trousers] }],
    })
    await act(() => queryClient.invalidateQueries())
    await user.click(within(dialog).getByRole('button', { name: 'Tạo phiếu trả' }))
    await screen.findByText('Đã tạo phiếu trả hàng.')
    expect(posted('/v1/orders/1/returns')).toMatchObject({
      items: [{ fulfillmentOrderLineId: 31, quantity: 1 }],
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
