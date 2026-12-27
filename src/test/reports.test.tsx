import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { SalesReport, SalesRow } from '../features/reports/model'
import { choose, fakeApi, openApp, staff } from './app'

const numbers = {
  orders: 2,
  quantity: 3,
  returned: 1,
  goods: 600_000,
  discounts: 50_000,
  returns: 100_000,
  sales: 450_000,
  previousSales: 300_000,
  cost: 200_000,
  profit: 200_000,
  unknownCost: 1,
}
const row = (values: Partial<SalesRow>): SalesRow => ({
  id: '1',
  name: null,
  variant: null,
  sku: null,
  from: null,
  to: null,
  productId: null,
  variantId: null,
  categoryId: null,
  channelId: null,
  customerId: null,
  ...numbers,
  ...values,
})
const report = (items: Array<SalesRow>): SalesReport => ({
  from: '2026-12-01',
  to: '2026-12-02',
  previousFrom: '2026-11-29',
  previousTo: '2026-11-30',
  totals: { ...numbers, orders: 7 },
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
  pageCount: 1,
})

const day = report([
  row({ id: '2026-12-01', from: '2026-12-01', to: '2026-12-01' }),
  row({ id: '2026-12-02', from: '2026-12-02', to: '2026-12-02', orders: 0, sales: 0 }),
])
const products = report([
  row({ id: '5', productId: 5, name: 'Áo thun' }),
  row({ id: '0', name: 'Đã xóa' }),
])

let api: ReturnType<typeof fakeApi>
let asked: Array<URLSearchParams>

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
  asked = []
  api.on['GET /v1/reports/sales'] = (_body, query) => {
    asked.push(query)
    return query.get('by') === 'day' ? day : products
  }
  api.on['GET /v1/categories'] = () => ({
    items: [],
    total: 0,
    page: 1,
    pageSize: 100,
    pageCount: 0,
  })
})

describe('the sales report', () => {
  it('opens from the menu, by day, with the total above the days', async () => {
    const user = userEvent.setup()
    await openApp('/users')
    await user.click(await screen.findByRole('link', { name: 'Báo cáo' }))
    await screen.findByRole('group', { name: /^Doanh thu thuần theo ngày/ })
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(rows[1].textContent).toContain('Tổng cộng')
    expect(rows[1].textContent).toContain('+50%')
    expect(rows[1].textContent).toContain('thiếu giá vốn 1 đơn')
    expect(rows[2].textContent).toContain('01/12/2026')
    // Nothing to open on a day without orders.
    expect(within(rows[3]).queryByRole('link')).toBeNull()
  })

  it('opens the orders behind a product', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/products/5'] = () => ({})
    const { router } = await openApp('/reports/sales')
    await user.click(
      within(await screen.findByRole('navigation', { name: 'Xem theo' })).getByRole('link', {
        name: 'Sản phẩm',
      }),
    )
    await user.click(await screen.findByRole('link', { name: 'Áo thun' }))
    await screen.findByRole('heading', { name: 'Đơn hàng' })
    expect(router.state.location.search).toMatchObject({
      state: 'valid',
      productId: 5,
      from: '2026-12-01',
      to: '2026-12-02',
    })
    // It can be taken off again.
    await user.click(await screen.findByRole('link', { name: /Sản phẩm.*số 5/ }))
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty('productId'))
  })

  it('starts at the first page when the period changes', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/reports/sales?by=product&page=2&sort=profit')
    await screen.findByRole('link', { name: 'Áo thun' })
    expect(asked.at(-1)?.get('sort')).toBe('profit')
    await choose(user, screen.getByLabelText('Khoảng thời gian'), '7 ngày')
    await waitFor(() => expect(asked.at(-1)?.get('range')).toBe('7d'))
    expect(asked.at(-1)?.get('page')).toBe('1')
    expect(router.state.location.search).toMatchObject({ by: 'product' })
  })

  it('leaves out what the person may not see', async () => {
    api.signedIn = staff(7, 'Grace', ['reports.view'])
    await openApp('/reports/sales?by=product&sort=profit')
    await screen.findByRole('table')
    // The API refuses to sort by it.
    expect(asked.at(-1)?.get('sort')).toBe('sales')
    expect(screen.getByText('Áo thun')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Áo thun' })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: /Lãi gộp/ })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Khách hàng' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Xuất/ })).toBeNull()
  })

  it('is not in the menu of people without the permission', async () => {
    api.signedIn = staff(7, 'Grace', ['orders.view'])
    await openApp('/orders')
    await screen.findByRole('link', { name: 'Đơn hàng' })
    expect(screen.queryByRole('link', { name: 'Báo cáo' })).toBeNull()
  })
})
