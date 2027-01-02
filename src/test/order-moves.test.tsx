import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { button, choose, openApp, page, staff } from './app'
import { openReturn, order, ordersApi } from './orders'

let api: ReturnType<typeof ordersApi>
beforeEach(() => {
  api = ordersApi()
})

describe('changing where products ship from', () => {
  const hat = { ...order.lines[0], id: 12, title: 'Hat', variantTitle: null, quantity: 1 }
  const [warehouse] = order.fulfillmentOrders
  const shop = {
    ...warehouse,
    id: 22,
    locationId: 3,
    location: 'Shop',
    lines: [{ id: 32, lineId: 12, remaining: 1 }],
  }
  const split = {
    ...order,
    lines: [...order.lines, hat],
    fulfillmentOrders: [warehouse, shop],
  }
  /** Where the two shirts could ship from: the shop has one of them, and the depot both. */
  const destinations = [
    {
      locationId: 4,
      location: 'Depot',
      lines: [{ fulfillmentOrderLineId: 31, ready: 2, movable: 2 }],
    },
    {
      locationId: 3,
      location: 'Shop',
      lines: [{ fulfillmentOrderLineId: 31, ready: 1, movable: 2 }],
    },
  ].map((one) => ({ ...one, fulfillmentOrderId: 21 }))

  beforeEach(() => {
    api.on['GET /v1/orders/1'] = () => split
    api.on['GET /v1/orders/1/moves'] = () => ({ items: destinations })
    api.on['POST /v1/orders/1/moves'] = () => ({
      ...split,
      fulfillmentOrders: [
        {
          ...shop,
          lines: [...shop.lines, { id: 33, lineId: 11, remaining: 2 }],
          coming: [{ transferId: 8, from: 'Warehouse', quantity: 1, missing: 0 }],
        },
      ],
    })
  })

  /** Opens the dialog of the shirts. */
  async function change() {
    const user = userEvent.setup()
    await openApp('/orders/1')
    const title = await screen.findByText('Chờ giao từ Warehouse')
    const group = within(title.closest('section')!)
    await user.click(group.getByRole('button', { name: 'Đổi kho giao' }))
    return { user, dialog: within(await screen.findByRole('dialog', { name: 'Đổi kho giao' })) }
  }

  it('gathers the order, and transfers what is missing', async () => {
    const { user, dialog } = await change()
    await dialog.findByText('Shop còn 1')
    dialog.getByText(/chung một kiện được/)
    dialog.getByText(/^Shop còn thiếu 1 món\. Một phiếu chuyển kho từ Warehouse/)
    // The dialog outlives what it was opened for, until the page is up to date.
    api.on['GET /v1/payment-gateways'] = async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      return { items: [] }
    }
    await user.click(dialog.getByRole('button', { name: 'Đổi kho và chuyển hàng' }))
    await screen.findByText('1 món còn đang chuyển từ Warehouse.')
    dialog.getByText('Shop còn 1')
    await screen.findByText('Đã đổi kho giao sang Shop và tạo phiếu chuyển kho.')
    expect(api.sent('POST')).toEqual([
      {
        key: expect.any(String),
        fulfillmentOrderId: 21,
        locationId: 3,
        items: [{ fulfillmentOrderLineId: 31, quantity: 2 }],
        transfer: true,
      },
    ])
    expect(screen.queryByText('Chờ giao từ Warehouse')).toBeNull()
    screen.getByText('1 món còn đang chuyển từ Warehouse.')
    expect(screen.getByRole('link', { name: 'Phiếu chuyển #8' }).getAttribute('href')).toBe(
      '/transfers/8',
    )
  })

  it('transfers nothing when the location has what moves', async () => {
    const { user, dialog } = await change()
    await dialog.findByText('Shop còn 1')
    const quantity = dialog.getByLabelText('Shirt, M')
    await user.clear(quantity)
    await user.type(quantity, '1')
    dialog.getByRole('button', { name: 'Đổi kho giao' })
    // Another location has others of them: back to everything.
    await choose(user, dialog.getByLabelText('Giao từ'), 'Depot')
    expect(dialog.getByLabelText('Shirt, M')).toHaveProperty('value', '2')
    expect(dialog.queryByText(/còn/)).toBeNull()
    await user.click(dialog.getByRole('button', { name: 'Đổi kho giao' }))
    await screen.findByText('Đã đổi kho giao sang Depot.')
    expect(api.sent('POST')[0]).toMatchObject({ locationId: 4, transfer: false })
  })

  it('only moves what is there for people who may not transfer stock', async () => {
    api.signedIn = staff(9, 'Sơn', ['orders.view', 'orders.ship'])
    const { user, dialog } = await change()
    await dialog.findByText(/^Bạn chỉ đổi được những món Shop đang có\./)
    expect(dialog.getByLabelText('Shirt, M')).toHaveProperty('value', '1')
    await user.click(dialog.getByRole('button', { name: 'Đổi kho giao' }))
    await waitFor(() => expect(api.sent('POST')).toHaveLength(1))
    expect(api.sent('POST')[0]).toMatchObject({
      items: [{ fulfillmentOrderLineId: 31, quantity: 1 }],
      transfer: false,
    })
  })

  it.each([
    [0, 'Có món chưa đổi hết được, vì cả Warehouse và Shop đều không đủ hàng.'],
    [1, /^Có món chưa đổi hết được, vì hàng còn đang chuyển tới Warehouse\./],
  ])('says why products stay while %i are on their way', async (quantity, text) => {
    const coming = [{ transferId: 8, from: 'Shop', quantity, missing: 1 }]
    api.on['GET /v1/orders/1'] = () => ({
      ...split,
      fulfillmentOrders: [{ ...warehouse, coming }, shop],
    })
    const [, one] = destinations
    api.on['GET /v1/orders/1/moves'] = () => ({
      items: [{ ...one, lines: [{ fulfillmentOrderLineId: 31, ready: 1, movable: 1 }] }],
    })
    const { dialog } = await change()
    await dialog.findByText(text)
    expect(dialog.getByLabelText('Shirt, M')).toHaveProperty('value', '1')
  })

  it('says what a transfer will not bring any more', async () => {
    const coming = [{ transferId: 8, from: 'Shop', quantity: 0, missing: 2 }]
    api.on['GET /v1/orders/1'] = () => ({ ...order, fulfillmentOrders: [{ ...warehouse, coming }] })
    await openApp('/orders/1')
    const text = /^Warehouse còn thiếu 2 món, vì hàng từ Shop không về đủ\./
    await screen.findByText(text)
    expect(screen.queryByText(/còn đang chuyển/)).toBeNull()
    await userEvent.click(await button('Giao hàng'))
    within(await screen.findByRole('dialog')).getByText(text)
  })

  it("isn't offered where nothing can move", async () => {
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      fulfillmentOrders: [{ ...warehouse, deliveryMethod: 'pickup', movable: false }],
    })
    await openApp('/orders/1')
    await button('Giao cho khách')
    expect(screen.queryByRole('button', { name: 'Đổi kho giao' })).toBeNull()
    expect(api.requests.some(({ path }) => path === '/v1/orders/1/moves')).toBe(false)
  })

  it("isn't offered to people who don't ship", async () => {
    api.signedIn = staff(9, 'Vera', 'viewer')
    await openApp('/orders/1')
    await screen.findByText('Chờ giao từ Warehouse')
    expect(screen.queryByRole('button', { name: 'Đổi kho giao' })).toBeNull()
  })

  it('stands in the timeline', async () => {
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      events: [
        {
          id: 1,
          type: 'order_items_moved',
          payload: { quantity: 2, from: 'Warehouse', to: 'Shop' },
          actor: 'Grace',
          createdAt: '2026-01-02T03:04:05Z',
        },
      ],
    })
    await openApp('/orders/1')
    const text = 'Đã đổi kho giao 2 món, từ Warehouse sang Shop'
    expect((await screen.findByText(text)).closest('li')?.textContent).toContain('Grace')
  })

  it('takes a return back to where that part of a product came from', async () => {
    api.on['GET /v1/locations'] = () =>
      page([
        { id: 2, name: 'Warehouse', priority: 1, pickup: false },
        { id: 3, name: 'Shop', priority: 2, pickup: true },
      ])
    const line = { id: 61, lineId: 11, quantity: 1, received: 0, reason: 'other', note: null }
    api.on['GET /v1/orders/1'] = () => ({
      ...order,
      fulfillmentOrders: [
        { ...warehouse, lines: [{ id: 31, lineId: 11, remaining: 0 }] },
        { ...shop, lines: [{ id: 32, lineId: 11, remaining: 0 }] },
      ],
      returns: [
        { ...openReturn, lines: [{ ...line, fulfillmentOrderLineId: 32, restockingFee: 0 }] },
      ],
    })
    const user = userEvent.setup()
    await openApp('/orders/1')
    await user.click(await button('Nhận hàng'))
    const dialog = within(await screen.findByRole('dialog'))
    await waitFor(() => expect(dialog.getByLabelText('Nhận tại').textContent).toContain('Shop'))
  })
})
