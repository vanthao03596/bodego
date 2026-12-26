import { screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { InventoryItem, StockRow } from '../features/inventory/model'
import type { Transfer } from '../features/transfers/model'
import { choose, fakeApi, openApp, staff } from './app'

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: Math.min(1, items.length),
})
const button = (name: string) => screen.findByRole('button', { name })

const names = { productId: 1, productTitle: 'Bag', variantTitle: 'Default Title', sku: 'BAG' }
const level = { available: 8, committed: 0, unavailable: 2, onHand: 10, incoming: 0 }
const row: StockRow = { id: 9, ...names, ...level, oversell: false }
const item: InventoryItem = {
  id: 9,
  ...names,
  tracked: true,
  levels: [{ locationId: 1, location: 'Warehouse', ...level }],
  movements: [],
}
const transfer: Transfer = {
  id: 3,
  from: null,
  to: 'Shop',
  reference: 'INV-7',
  status: 'in_transit',
  expectedOn: null,
  quantity: 5,
  received: 0,
  createdAt: '2026-01-01T00:00:00Z',
  closedAt: null,
  actor: 'Grace',
  lines: [
    {
      id: 31,
      inventoryItemId: 9,
      productTitle: 'Bag',
      variantTitle: 'Default Title',
      sku: 'BAG',
      quantity: 5,
      received: 0,
    },
  ],
}

let api: ReturnType<typeof fakeApi>
const posted = () => api.requests.filter(({ method }) => method === 'POST').map(({ body }) => body)
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  api.on['GET /v1/locations'] = () =>
    page([
      { id: 1, name: 'Warehouse', priority: 1, pickup: false },
      { id: 2, name: 'Shop', priority: 2, pickup: true },
    ])
  api.on['GET /v1/inventory'] = () => page([row])
  api.on['GET /v1/inventory/9'] = () => item
  api.on['GET /v1/transfers/3'] = () => transfer
})

describe('transfers', () => {
  it('order goods from a supplier and receive a part', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/transfers'] = () => transfer
    api.on['POST /v1/transfers/3/receive'] = () => ({ ...transfer, received: 2 })
    await openApp('/transfers/new')
    await user.click(await screen.findByRole('combobox', { name: 'Thêm sản phẩm' }))
    await user.click(await screen.findByRole('option', { name: /Bag/ }))
    const quantity = screen.getByLabelText('Số lượng Bag')
    await user.clear(quantity)
    await user.type(quantity, '5')
    await user.click(await button('Tạo phiếu chuyển'))
    await screen.findByText('Chọn một địa điểm.')
    await choose(user, screen.getByLabelText('Đến'), 'Shop')
    await user.click(await button('Tạo phiếu chuyển'))

    await screen.findByRole('heading', { name: 'Phiếu chuyển #3' })
    await user.click(await button('Nhận hàng'))
    const dialog = await screen.findByRole('dialog', { name: 'Nhận tại Shop' })
    const arrived = within(dialog).getByRole('textbox', { name: 'Bag' })
    await user.clear(arrived)
    await user.type(arrived, '2')
    await user.click(within(dialog).getByRole('button', { name: 'Nhận hàng' }))
    await screen.findByText('Đã nhập kho tại Shop.')
    expect(posted()).toEqual([
      {
        key: expect.any(String),
        fromLocationId: null,
        toLocationId: 2,
        reference: '',
        expectedOn: '',
        items: [{ inventoryItemId: 9, quantity: 5 }],
      },
      { key: expect.any(String), items: [{ lineId: 31, quantity: 2 }] },
    ])
  })

  it('show a viewer no buttons', async () => {
    api.signedIn = staff(8, 'Vic', 'viewer')
    await openApp('/transfers/3')
    await screen.findByRole('heading', { name: 'Phiếu chuyển #3' })
    expect(screen.queryByRole('button', { name: 'Nhận hàng' })).toBeNull()
  })
})

describe('stock set aside', () => {
  it('goes back on sale, but never more than there is', async () => {
    const user = userEvent.setup()
    api.on['POST /v1/inventory/9/set-aside'] = () => item
    await openApp('/inventory/9')
    await user.click(await button('Giữ lại'))
    const dialog = await screen.findByRole('dialog', { name: 'Giữ hàng lại' })
    await choose(user, within(dialog).getByLabelText('Việc cần làm'), 'Đưa ra bán lại')
    const howMany = within(dialog).getByLabelText('Số lượng')
    const submit = within(dialog).getByRole('button', { name: 'Đưa ra bán' })
    await user.type(howMany, '3')
    expect(submit).toHaveProperty('disabled', true)
    await user.clear(howMany)
    await user.type(howMany, '2')
    await user.click(submit)
    await screen.findByText('Đã đưa ra bán lại.')
    expect(posted()).toEqual([
      { key: expect.any(String), locationId: 1, delta: -2, reason: 'quality_check' },
    ])
  })
})
