import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { Order } from '../features/orders/model'
import { button, openApp, problem, staff } from './app'
import { more, noCounts, order, ordersApi, parcel } from './orders'

let api: ReturnType<typeof ordersApi>
beforeEach(() => {
  api = ordersApi()
})

type Parcel = Order['fulfillments'][number]
const sent = (change: Partial<Parcel> = {}): Order => ({
  ...order,
  fulfillmentStatus: 'fulfilled',
  fulfillmentOrders: [
    {
      ...order.fulfillmentOrders[0],
      parcel: null,
      due: 0,
      lines: [{ id: 31, lineId: 11, remaining: 0, worth: 0 }],
    },
  ],
  fulfillments: [{ ...parcel, deliveryStatus: 'in_transit', cancellable: true, ...change }],
})
const CANCEL = 'POST /v1/orders/1/fulfillments/51/cancel'

/** Opens the question, from the parcel's menu. */
async function ask() {
  const user = userEvent.setup()
  await openApp('/orders/1')
  await user.click(await button('Thao tác với #1001-F1'))
  await user.click(await screen.findByRole('menuitem', { name: 'Hủy giao hàng' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Hủy giao hàng #1001-F1?' })
  return { user, dialog: within(dialog) }
}

describe('cancelling a shipment', () => {
  it('has the products wait to ship again, and the order can be cancelled', async () => {
    api.on['GET /v1/orders/1'] = () => sent()
    api.on[CANCEL] = () => order
    const { user, dialog } = await ask()
    dialog.getByText(/^Chỉ hủy khi hàng còn ở cửa hàng\./)
    // Nobody but staff knows that this carrier is coming.
    dialog.getByText(/^Mã G1 do nhân viên nhập/)
    expect(dialog.queryByText(/email/)).toBeNull()

    // The parcel is gone from the page before the rest of it is up to date.
    api.on['GET /v1/orders/counts'] = () =>
      new Promise((resolve) => setTimeout(resolve, 50, noCounts))
    await user.click(dialog.getByRole('button', { name: 'Hủy giao hàng' }))
    await screen.findByText('Đã hủy giao hàng #1001-F1.')
    expect(api.sent('POST')).toHaveLength(1)
    await screen.findByText('Chờ giao từ Warehouse')
    await button('Giao hàng')
    expect(screen.queryByText('Kiện hàng #1001-F1')).toBeNull()
    await more(user, 'Hủy đơn')
  })

  it('cancels the waybill too, and stays as it is when the carrier refuses', async () => {
    const waybill = {
      carrier: 'ghn',
      code: 'L1',
      status: 'ready_to_pick',
      test: false,
      cod: 330_000,
      fee: 22_000,
      expectedAt: null,
      addressChanged: false,
    }
    api.on['GET /v1/orders/1'] = () => sent({ trackingNumber: 'L1', waybill })
    api.on[CANCEL] = () => problem(409, 'GHN không hủy được: đã lấy hàng')
    const { user, dialog } = await ask()
    dialog.getByText('Vận đơn L1 cũng được hủy. Nếu GHN đã lấy hàng thì không hủy được.')
    expect(dialog.queryByText(/do nhân viên nhập/)).toBeNull()
    await user.click(dialog.getByRole('button', { name: 'Hủy giao hàng' }))
    await dialog.findByText('GHN không hủy được: đã lấy hàng')
    await user.click(dialog.getByRole('button', { name: 'Đóng' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    screen.getByText('Kiện hàng #1001-F1')
  })

  it('says when the customer was told that the parcel is coming', async () => {
    api.on['GET /v1/orders/1'] = () => ({ ...sent(), email: 'mai@example.com' })
    const { dialog } = await ask()
    const notice = 'Khách không nhận email về việc này. Hãy báo khách nếu cần.'
    expect(await dialog.findByText(notice)).toBeTruthy()
  })

  it("isn't offered once the parcel can't come back", async () => {
    api.on['GET /v1/orders/1'] = () => sent({ cancellable: false })
    const user = userEvent.setup()
    await openApp('/orders/1')
    await user.click(await button('Thao tác với #1001-F1'))
    await screen.findByRole('menuitem', { name: 'Khách không nhận' })
    expect(screen.queryByRole('menuitem', { name: 'Hủy giao hàng' })).toBeNull()
  })

  it("isn't offered to people who don't ship", async () => {
    api.signedIn = staff(9, 'Vera', 'viewer')
    api.on['GET /v1/orders/1'] = () => sent()
    await openApp('/orders/1')
    await screen.findByText('Kiện hàng #1001-F1')
    expect(screen.queryByRole('button', { name: 'Thao tác với #1001-F1' })).toBeNull()
  })

  it('stands in the timeline', async () => {
    const event = {
      id: 1,
      type: 'order_fulfillment_cancelled',
      payload: { fulfillment: '#1001-F1', quantity: 2 },
      actor: 'Grace',
      createdAt: '2026-01-02T03:04:05Z',
    }
    api.on['GET /v1/orders/1'] = () => ({ ...order, events: [event] })
    await openApp('/orders/1')
    const text = await screen.findByText('Hủy giao hàng: #1001-F1')
    expect(text.closest('li')?.textContent).toContain('Grace')
  })
})
