import { addDays, todayDate } from '@ui-sdk/core/date'
import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { DashboardSummary, DashboardTodo } from '../features/dashboard/model'
import { fakeApi, openApp, staff } from './app'

const summary: DashboardSummary = {
  sales: { current: 500_000, previous: 400_000 },
  orders: { current: 2, previous: 2 },
  customers: { current: 0, previous: 1 },
  points: [
    { date: '2026-12-25', hour: null, sales: 200_000, orders: 1, previousSales: 100_000 },
    { date: '2026-12-26', hour: null, sales: 300_000, orders: 1, previousSales: 300_000 },
  ],
  profit: { current: 150_000, previous: 200_000, sales: 300_000, unknownCost: 1 },
  breakdown: {
    goods: 600_000,
    discounts: 60_000,
    returns: 40_000,
    shipping: 30_000,
    tax: 50_000,
    adjustments: 0,
    total: 580_000,
  },
  bestSellers: [],
}

const todo: DashboardTodo = {
  orders: {
    toShip: 3,
    lateToShip: 1,
    lateUntil: '2026-12-24',
    unpaid: 2,
    unpaidAmount: 900_000,
    deliveredUnpaid: 1,
    deliveredUnpaidAmount: 400_000,
    owed: 0,
    owedAmount: 0,
    openReturns: 0,
    refusedReturns: 0,
    abandonedCarts: 4,
    abandonedAmount: 700_000,
  },
  lowStock: 5,
}

let api: ReturnType<typeof fakeApi>
let ordersAsked: URLSearchParams | undefined

beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
  api.on['GET /v1/dashboard/summary'] = () => summary
  api.on['GET /v1/dashboard/todo'] = () => todo
  api.on['GET /v1/orders'] = (_body, query) => {
    ordersAsked = query
    return { items: [], total: 0, page: 1, pageSize: 25, pageCount: 0 }
  }
})

describe('the overview', () => {
  it('opens the orders behind a day of the chart', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/dashboard')
    const chart = await screen.findByRole('group', { name: /^Doanh thu thuần theo ngày/ })

    chart.focus()
    await user.keyboard('{ArrowLeft}')
    expect(
      screen.getByText(
        (text) =>
          text.startsWith('Thứ Sáu, 25/12, 1 đơn hàng: 200.000') && text.includes('30 ngày trước'),
      ),
    ).toBeTruthy()
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { name: 'Đơn hàng' })
    expect(router.state.location.search).toMatchObject({
      from: '2026-12-25',
      to: '2026-12-25',
      state: 'valid',
    })
    await waitFor(() => expect(ordersAsked?.get('from')).toBe('2026-12-25'))
  })

  it('opens the orders behind a number', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/dashboard')
    const numbers = (await screen.findByText('Khách hàng mới')).closest('dl')!
    await user.click(within(numbers).getByRole('link', { name: 'Doanh thu thuần' }))
    await screen.findByRole('heading', { name: 'Đơn hàng' })
    expect(router.state.location.search).toMatchObject({ from: '2026-12-25', to: '2026-12-26' })
  })

  it('compares today by the hour', async () => {
    let range: string | null = null
    api.on['GET /v1/dashboard/summary'] = (_body, query) => {
      range = query.get('range')
      return {
        ...summary,
        points: summary.points.map((point, hour) => ({ ...point, date: '2026-12-26', hour })),
      }
    }
    await openApp('/dashboard?range=today')
    await screen.findByRole('group', { name: /^Doanh thu thuần theo giờ/ })
    expect(range).toBe('today')
    expect(screen.getAllByText('so với cùng giờ hôm qua')).toHaveLength(5)
  })
})

describe('what is waiting', () => {
  it('opens all of them, or only those that can wait no longer', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/dashboard')
    await user.click(await screen.findByRole('link', { name: '1 đơn từ 24/12 về trước' }))
    await screen.findByRole('heading', { name: 'Đơn hàng' })
    expect(router.state.location.search).toMatchObject({ needs: 'shipping', to: '2026-12-24' })

    await router.navigate({ to: '/dashboard' })
    await user.click(await screen.findByRole('link', { name: 'Đơn chờ thu tiền' }))
    await screen.findByRole('heading', { name: 'Đơn hàng' })
    expect(router.state.location.search).toMatchObject({ needs: 'payment' })
    expect(router.state.location.search).not.toHaveProperty('delivery')
  })

  it('is all that staff without reports see, and the sales are never asked for', async () => {
    api.signedIn = staff(8, 'Kim', ['orders.view'])
    api.on['GET /v1/dashboard/todo'] = () => ({ ...todo, lowStock: null })
    const { router } = await openApp('/')
    await screen.findByRole('link', { name: 'Đơn chờ giao' })
    expect(router.state.location.pathname).toBe('/dashboard')
    expect(screen.queryByText('Biến thể sắp hết hàng')).toBeNull()
    expect(screen.queryByText('Tình hình bán hàng')).toBeNull()
    expect(api.requests.map(({ path }) => path)).not.toContain('/v1/dashboard/summary')
  })
})

describe('the gross profit', () => {
  it('says how many orders it leaves out', async () => {
    await openApp('/dashboard')
    await screen.findByText('1 đơn thiếu giá vốn, chưa tính')
    expect(screen.getByText('50% doanh thu thuần')).toBeTruthy()
  })

  it('stays hidden from people who may not see costs', async () => {
    api.signedIn = staff(8, 'Kim', ['reports.view'])
    api.on['GET /v1/dashboard/summary'] = () => ({ ...summary, profit: null })
    await openApp('/dashboard')
    await screen.findByText('Doanh thu gồm những gì')
    expect(screen.queryByText('Lãi gộp')).toBeNull()
  })
})

describe('the date filter of orders', () => {
  it('takes two typed days, and is cleared with the others', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    await user.click(await screen.findByRole('button', { name: 'Thêm bộ lọc' }))
    const from = await screen.findByLabelText<HTMLInputElement>('Ngày đặt: từ ngày')
    const to = screen.getByLabelText<HTMLInputElement>('Ngày đặt: đến ngày')
    await user.type(from, '1/12/2026')
    await user.type(to, '25/12/2026{Enter}')
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ from: '2026-12-01', to: '2026-12-25' }),
    )

    await user.click(screen.getAllByText('Xóa bộ lọc')[0])
    await waitFor(() => expect(router.state.location.search).not.toHaveProperty('from'))
    expect(router.state.location.search).not.toHaveProperty('to')
    await user.click(screen.getByRole('button', { name: 'Thêm bộ lọc' }))
    const cleared = await screen.findByLabelText<HTMLInputElement>('Ngày đặt: từ ngày')
    expect(cleared.value).toBe('')
  })

  it('has the usual ranges next to the calendar', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/orders')
    await user.click(await screen.findByRole('button', { name: 'Thêm bộ lọc' }))
    await user.click(await screen.findByRole('button', { name: 'Mở lịch' }))
    await user.click(await screen.findByRole('button', { name: '7 ngày qua' }))
    const now = todayDate()
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ from: addDays(now, -6), to: now }),
    )
  })

  it('reads a link that holds only the first day as "until today"', async () => {
    const user = userEvent.setup()
    await openApp('/orders?from=2026-01-05')
    await screen.findByRole('link', { name: 'Bỏ lọc Ngày đặt: từ 05/01/2026' })
    await user.click(screen.getByRole('button', { name: 'Thêm bộ lọc' }))
    const from = await screen.findByLabelText<HTMLInputElement>('Ngày đặt: từ ngày')
    expect(from.value).toBe('05/01/2026')
    expect(screen.getByLabelText<HTMLInputElement>('Ngày đặt: đến ngày').value).not.toBe('')
  })
})
