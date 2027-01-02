import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { SalesReport, SalesRow } from '../features/reports/model'
import { choose, fakeApi, openApp, page, staff } from './app'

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
  staffId: null,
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
  api.on['GET /v1/categories'] = () => page([])
})

describe('the sales report', () => {
  it('opens from the menu, by day, with the total above the days', async () => {
    const user = userEvent.setup()
    await openApp('/users')
    await user.click(await screen.findByRole('link', { name: 'Báo cáo' }))
    const main = await screen.findByRole('main')
    await user.click(await within(main).findByRole('link', { name: /^Bán hàng và lãi gộp/ }))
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

  it('opens the orders of a staff member, not those of customers themselves', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/reports/sales'] = () =>
      report([row({ id: '4', staffId: 4, name: 'Lan' }), row({ id: '', name: null })])
    api.on['GET /v1/orders/staff'] = () => ({ items: [{ id: 4, name: 'Lan' }] })
    const { router } = await openApp('/reports/sales?by=staff')
    await screen.findByText('Khách tự đặt')
    expect(screen.queryByRole('link', { name: 'Khách tự đặt' })).toBeNull()
    await user.click(await screen.findByRole('link', { name: 'Lan' }))
    await screen.findByRole('heading', { name: 'Đơn hàng' })
    expect(router.state.location.search).toMatchObject({ state: 'valid', staffId: 4 })
    await user.click(await screen.findByRole('link', { name: /Nhân viên tạo.*Lan/ }))
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty('staffId'))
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

const money = {
  payments: 3,
  collected: 900_000,
  refunded: 100_000,
  net: 800_000,
  previousNet: 400_000,
  gateways: { cod: 500_000, bank_transfer: 300_000 },
}
const nothing = { ...money, payments: 0, collected: 0, refunded: 0, net: 0, gateways: {} }
const step = (date: string) => ({ id: date, from: date, to: date, gateway: null })
describe('the payment report', () => {
  it('has a column for each way of paying, and opens the payments behind a day', async () => {
    const user = userEvent.setup()
    let entries: URLSearchParams | undefined
    api.on['GET /v1/reports/payments'] = () => ({
      ...page([
        { ...step('2026-12-01'), ...money },
        { ...step('2026-12-02'), ...nothing },
      ]),
      from: '2026-12-01',
      to: '2026-12-02',
      previousFrom: '2026-11-29',
      previousTo: '2026-11-30',
      totals: money,
    })
    api.on['GET /v1/reports/payments/entries'] = (_body, query) => {
      entries = query
      return {
        ...page([
          {
            id: 9,
            at: '2026-12-01T03:00:00Z',
            orderId: 4,
            number: '#1004',
            gateway: 'cod',
            reference: null,
            amount: -100_000,
          },
        ]),
        from: '2026-12-01',
        to: '2026-12-01',
        amount: -100_000,
      }
    }
    await openApp('/reports/payments')
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Thu hộ (COD)' })).toBeTruthy()
    const rows = within(table).getAllByRole('row')
    expect(within(rows[3]).queryByRole('link')).toBeNull()
    await user.click(within(rows[2]).getByRole('link', { name: '01/12/2026' }))
    const order = await screen.findByRole('link', { name: '#1004' })
    expect(order.closest('tr')?.textContent).toContain('Hoàn')
    expect(entries?.get('from')).toBe('2026-12-01')
    expect(entries?.get('to')).toBe('2026-12-01')
  })
})

describe('the orders that are not paid', () => {
  const unarrived = (id: number, fulfillmentStatus: string, deliveryStatus: string | null) => ({
    id,
    number: `#100${id}`,
    customer: null,
    channel: null,
    gateway: 'cod',
    createdAt: '2026-12-10T03:00:00Z',
    days: 3,
    fulfillmentStatus,
    deliveryStatus,
    delivered: false,
    deliveredAt: null,
    total: 200_000,
    paid: 0,
    owed: 200_000,
    arrivedOwed: 0,
  })
  it('shows a group of them, without names for people who may not see orders', async () => {
    const user = userEvent.setup()
    api.signedIn = staff(7, 'Grace', ['reports.view'])
    const groups: Array<string | null> = []
    api.on['GET /v1/reports/unpaid'] = (_body, query) => {
      groups.push(query.get('group'))
      return {
        ...page([
          {
            id: 4,
            number: '#1004',
            customer: null,
            channel: null,
            gateway: 'cod',
            createdAt: '2026-12-01T03:00:00Z',
            days: 12,
            fulfillmentStatus: 'fulfilled',
            deliveryStatus: 'in_transit',
            delivered: true,
            deliveredAt: null,
            total: 500_000,
            paid: 200_000,
            owed: 300_000,
            arrivedOwed: 120_000,
          },
          unarrived(5, 'fulfilled', 'in_transit'),
          unarrived(6, 'fulfilled', 'refused'),
          unarrived(7, 'unfulfilled', null),
        ]),
        groups: {
          all: { orders: 5, amount: 900_000 },
          delivered: { orders: 1, amount: 120_000 },
          week: { orders: 1, amount: 300_000 },
          month: { orders: 0, amount: 0 },
        },
      }
    }
    await openApp('/reports/unpaid')
    await user.click(await screen.findByRole('link', { name: /^Đã giao, chưa thu/ }))
    await waitFor(() => expect(groups.at(-1)).toBe('delivered'))
    const delivery = (number: string) =>
      within(screen.getByRole('row', { name: new RegExp(number) })).getAllByRole('cell')[2]
        .textContent
    expect(['#1004', '#1005', '#1006', '#1007'].map(delivery)).toEqual([
      'Đã giao',
      'Đang giao',
      'Khách không nhận',
      'Chưa giao',
    ])
    expect(screen.getByText(/đã 12 ngày/)).toBeTruthy()
    expect(screen.getByText(/120\.000.*của kiện đã giao/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: '#1004' })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Khách hàng' })).toBeNull()
  })
})

describe('the revenue book', () => {
  it('starts with the months of this year, and opens the documents of one', async () => {
    const user = userEvent.setup()
    const amounts = {
      goods: 500_000,
      shipping: 30_000,
      returns: 100_000,
      revenue: 430_000,
      tax: 43_000,
      adjustments: -20_000,
      total: 493_000,
    }
    let range: string | null = null
    api.on['GET /v1/reports/tax'] = (_body, query) => {
      range = query.get('range')
      return {
        ...page([
          { id: '2026-11-01', from: '2026-11-01', to: '2026-11-30', documents: 2, ...amounts },
        ]),
        from: '2026-11-01',
        to: '2026-11-30',
        documents: 2,
        totals: amounts,
      }
    }
    api.on['GET /v1/reports/tax/entries'] = () => ({
      ...page([
        {
          id: 'r1',
          date: '2026-11-03',
          kind: 'return',
          number: '#1004-R1',
          orderId: 4,
          ...amounts,
        },
      ]),
      from: '2026-11-01',
      to: '2026-11-30',
      totals: amounts,
    })
    const { router } = await openApp('/reports/tax')
    await user.click(await screen.findByRole('link', { name: '11/2026' }))
    expect(range).toBe('year')
    const document = (await screen.findByRole('link', { name: '#1004-R1' })).closest('tr')
    expect(document?.textContent).toContain('Nhận hàng trả')
    expect(document?.textContent).toContain('03/11/2026')
    expect(router.state.location.search).toMatchObject({ by: 'entry', from: '2026-11-01' })
  })
})

describe('the stock reports', () => {
  const flow = {
    opening: 10,
    in: 26,
    out: 7,
    closing: 29,
    received: 20,
    returned: 0,
    shipped: 1,
    transferred: -2,
    adjusted: 2,
    value: 2_900_000,
    unknownCost: 0,
  }
  let queries: Array<URLSearchParams>
  beforeEach(() => {
    queries = []
    api.on['GET /v1/locations'] = () =>
      page([
        { id: 1, name: 'Kho chính', priority: 1, pickup: false },
        { id: 2, name: 'Kho hai', priority: 2, pickup: false },
      ])
    api.on['GET /v1/reports/stock'] = (_body, query) => {
      queries.push(query)
      const locations = query.get('by') === 'location'
      return {
        ...page(
          locations
            ? [{ ...flow, id: 2, name: 'Kho hai', variant: null, sku: null }]
            : [
                { ...flow, id: 5, name: 'Áo thun', variant: 'M', sku: 'AT-M' },
                {
                  ...flow,
                  id: 6,
                  name: 'Áo mới',
                  variant: 'Default Title',
                  sku: '',
                  value: 0,
                  unknownCost: 1,
                },
              ],
        ),
        from: '2026-12-01',
        to: '2026-12-27',
        totals: { ...flow, unknownCost: 1 },
      }
    }
  })

  it('goes from a location to its items, and says which have no cost', async () => {
    const user = userEvent.setup()
    await openApp('/reports/stock?by=location')
    await user.click(await screen.findByRole('link', { name: 'Kho hai' }))
    await screen.findByRole('link', { name: 'Áo thun, M' })
    expect(queries.at(-1)?.get('range')).toBe('month')
    expect(queries.at(-1)?.get('locationId')).toBe('2')
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(rows[1].textContent).toMatch(/Tổng cộng.*2\.900\.000/)
    // Not known, so not worth nothing.
    expect(rows[3].textContent).toContain('Áo mới')
    expect(rows[3].textContent).not.toContain('₫')
    expect(screen.getByText(/1 mặt hàng chưa có giá vốn/)).toBeTruthy()
    expect(screen.getByText(/theo giá vốn vào cuối kỳ/)).toBeTruthy()
  })

  it('lists what runs out first, and what costs the most among the idle', async () => {
    const user = userEvent.setup()
    const group = { items: 1, value: 875_000, unknownCost: 0 }
    api.on['GET /v1/reports/stock-health'] = (_body, query) => {
      queries.push(query)
      return {
        ...page([
          {
            id: 5,
            name: 'Thắt lưng',
            variant: 'Default Title',
            sku: 'TL',
            available: 5,
            incoming: 0,
            onHand: 5,
            sold: 0,
            daysLeft: null,
            lastSoldAt: null,
            value: 875_000,
          },
        ]),
        groups: { low: group, idle: group, all: group },
      }
    }
    await openApp('/reports/stock-health')
    await user.click(await screen.findByRole('link', { name: /^Tồn lâu/ }))
    await waitFor(() => expect(queries.at(-1)?.get('group')).toBe('idle'))
    expect(queries[0].get('sort')).toBe('daysLeft')
    expect(queries.at(-1)?.get('sort')).toBe('value')
    expect(queries.at(-1)?.get('dir')).toBe('desc')
    expect(await screen.findByText('Chưa ai đặt')).toBeTruthy()
  })

  it('are only for people who may see the stock', async () => {
    api.signedIn = staff(7, 'Grace', ['reports.view'])
    await openApp('/reports')
    await screen.findByRole('heading', { name: 'Bán hàng' })
    expect(screen.queryByRole('heading', { name: 'Kho' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Xuất nhập tồn' })).toBeNull()
  })

  it('do not sort by cost for people who may not see it', async () => {
    api.signedIn = staff(7, 'Grace', ['reports.view', 'inventory.view'])
    await openApp('/reports/stock?sort=value')
    await screen.findByRole('table')
    expect(queries.at(-1)?.get('sort')).toBe('name')
    expect(screen.queryByRole('columnheader', { name: /Giá trị/ })).toBeNull()
  })
})

describe('the report on returns', () => {
  const rates = {
    orders: 25,
    cancelled: 2,
    reached: 20,
    refused: 1,
    delivered: 19,
    returned: 3,
    exchanged: 1,
    cancelledGoods: 200_000,
    returnedGoods: 300_000,
    reason: 'too_small',
  }
  const { sales: _sales, ...subject } = row({ id: '5', productId: 5, name: 'Áo thun' })
  const period = { from: '2026-12-01', to: '2026-12-02' }

  it('shows how often and why, and opens the orders with the cancelled ones', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/products/5'] = () => ({})
    api.on['GET /v1/reports/returns'] = () => ({
      ...page([{ ...subject, ...rates }]),
      ...period,
      totals: rates,
    })
    const { router } = await openApp('/reports/returns')
    const link = await screen.findByRole('link', { name: 'Áo thun' })
    const text = link.closest('tr')?.textContent
    // Of the orders placed, those that arrived and those that were taken.
    expect(text).toContain('2 (8%)')
    expect(text).toContain('1 (5%)')
    expect(text).toMatch(/3 \(15,8%\)1 \(33,3%\)/) // Exchanges are a part of what came back.
    expect(text).toContain('Quá nhỏ')
    await user.click(link)
    await waitFor(() => expect(router.state.location.pathname).toBe('/orders'))
    expect(router.state.location.search).toMatchObject({ productId: 5, from: '2026-12-01' })
    expect(router.state.location.search).not.toHaveProperty('state')
  })

  it('lists the reasons of each kind', async () => {
    const user = userEvent.setup()
    api.on['GET /v1/reports/returns'] = () => ({ ...page([]), ...period, totals: rates })
    api.on['GET /v1/reports/returns/reasons'] = () => ({
      ...page([
        { kind: 'cancelled', reason: 'unpaid', orders: 1, quantity: 1, of: 4 },
        { kind: 'returned', reason: 'too_small', orders: 2, quantity: 3, of: 3 },
        { kind: 'exchanged', reason: 'too_small', orders: 1, quantity: 1, of: 1 },
      ]),
      ...period,
    })
    await openApp('/reports/returns')
    await user.click(await screen.findByRole('link', { name: 'Lý do' }))
    const reason = await screen.findByText('Quá hạn thanh toán')
    expect(reason.closest('tr')?.textContent).toContain('25%')
    screen.getByText('Trả lấy tiền')
    screen.getByText('Đổi hàng')
  })
})

describe('the report on discounts', () => {
  it('counts orders with two codes once in the total', async () => {
    const used = {
      orders: 2,
      products: 20_000,
      shipping: 0,
      amount: 20_000,
      sales: 300_000,
      manual: false,
    }
    api.on['GET /v1/reports/discounts'] = () => ({
      ...page([
        { ...used, id: '1 ten', discountId: 1, title: 'Mười', code: 'TEN', automatic: false },
        { ...used, id: '2', discountId: null, title: 'Đã xóa', code: null, automatic: true },
        {
          ...used,
          id: 'staff 3',
          discountId: null,
          title: 'Lan',
          code: null,
          automatic: false,
          manual: true,
        },
      ]),
      from: '2026-12-01',
      to: '2026-12-02',
      totals: { ...used, orders: 3 },
      allOrders: 6,
    })
    await openApp('/reports/discounts')
    expect(await screen.findByText('3 trong 6 đơn')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'TEN' }).getAttribute('href')).toBe('/discounts/1')
    // Nothing to open.
    expect(screen.queryByRole('link', { name: 'Đã xóa' })).toBeNull()
    expect(screen.getByText('Đã xóa').closest('tr')?.textContent).toContain('Tự động')
    screen.getByText('Lan bớt khi tạo đơn')
    expect(screen.getByText('TEN').closest('tr')?.textContent).toMatch(/150\.000/)
  })
})

describe('the report on customers', () => {
  it('has the months of this year, and opens the orders of one', async () => {
    const user = userEvent.setup()
    const numbersOf = {
      buyers: 4,
      new: 3,
      returning: 2,
      firstOrders: 3,
      repeatOrders: 2,
      firstSales: 300_000,
      repeatSales: 250_000,
      otherOrders: 1,
      sales: 600_000,
    }
    let range: string | null = null
    api.on['GET /v1/reports/customers'] = (_body, query) => {
      range = query.get('range')
      return {
        ...page([{ id: '2026-11-01', from: '2026-11-01', to: '2026-11-30', ...numbersOf }]),
        from: '2026-11-01',
        to: '2026-11-30',
        totals: numbersOf,
      }
    }
    const { router } = await openApp('/reports/customers')
    const month = await screen.findByRole('link', { name: '11/2026' })
    expect(range).toBe('year')
    expect(month.closest('tr')?.textContent).toContain('50%')
    expect(screen.getByText(/1 đơn của khách đã xóa/)).toBeTruthy()
    await user.click(month)
    await waitFor(() => expect(router.state.location.pathname).toBe('/orders'))
    expect(router.state.location.search).toMatchObject({ state: 'valid', to: '2026-11-30' })
  })
})
