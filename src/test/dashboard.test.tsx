import { addDays } from '@ui-sdk/core/date'
import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { DashboardSummary, DashboardTodo } from '../features/dashboard/model'
import { withinAYear } from '../features/dashboard/period-picker'
import { today } from '../lib/format'
import { choose, fakeApi, openApp, page, staff } from './app'

const summary: DashboardSummary = {
  from: '2026-12-25',
  to: '2026-12-26',
  previousFrom: '2026-12-23',
  previousTo: '2026-12-24',
  sales: { current: 500_000, previous: 400_000 },
  orders: { current: 2, previous: 2 },
  returning: { count: { current: 1, previous: 1 }, of: { current: 2, previous: 4 } },
  refused: { count: { current: 1, previous: 0 }, of: { current: 4, previous: 0 } },
  returned: { count: { current: 2, previous: 0 }, of: { current: 3, previous: 0 } },
  exchanged: { count: { current: 1, previous: 0 }, of: { current: 2, previous: 0 } },
  points: [
    {
      date: '2026-12-25',
      until: '2026-12-25',
      hour: null,
      sales: 200_000,
      orders: 1,
      profit: -50_000,
      previousSales: 100_000,
      previousOrders: 1,
      previousProfit: 40_000,
    },
    {
      date: '2026-12-26',
      until: '2026-12-26',
      hour: null,
      sales: 300_000,
      orders: 1,
      profit: 200_000,
      previousSales: 300_000,
      previousOrders: 1,
      previousProfit: 160_000,
    },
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
  bestSellers: [
    { productId: 1, title: 'Đầm', imageId: null, quantity: 1, sales: 300_000, profit: 100_000 },
    { productId: 2, title: 'Áo', imageId: null, quantity: 5, sales: 200_000, profit: null },
  ],
  channels: [
    { id: 1, name: 'Website', sales: 400_000, orders: 1 },
    { id: 2, name: 'Cửa hàng', sales: 100_000, orders: 1 },
  ],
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
    openReturns: 2,
    refusedReturns: 0,
    askedReturns: 1,
    unmatchedTransfers: 0,
    unmatchedAmount: 0,
    abandonedCarts: 4,
    abandonedAmount: 700_000,
  },
  stock: { low: 5, idle: 2, idleValue: 1_000_000 },
  reviews: 0,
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
    return page([])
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
          text.startsWith('Thứ Sáu, 25/12, 1 đơn hàng: 200.000') && text.includes('Kỳ trước'),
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
    const numbers = (await screen.findByText('Khách mua lại')).closest('dl')!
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
    expect(screen.getAllByText('so với kỳ trước')).toHaveLength(5)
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

    // No tab is about these, so the list says what it shows.
    await router.navigate({ to: '/dashboard' })
    await user.click(await screen.findByRole('link', { name: '1 đơn chờ duyệt' }))
    await screen.findByText(/Yêu cầu đổi trả chờ duyệt/)
    expect(ordersAsked?.get('needs')).toBe('answer')
  })

  it('is all that staff without reports see, and the sales are never asked for', async () => {
    api.signedIn = staff(8, 'Kim', ['orders.view'])
    api.on['GET /v1/dashboard/todo'] = () => ({
      orders: { ...todo.orders, unmatchedTransfers: 2, unmatchedAmount: 500_000 },
      stock: null,
      reviews: null,
    })
    const { router } = await openApp('/')
    await screen.findByRole('link', { name: 'Đơn chờ giao' })
    expect(router.state.location.pathname).toBe('/dashboard')
    screen.getByRole('link', { name: 'Chuyển khoản chưa rõ đơn' })
    expect(screen.queryByText('Sắp hết hoặc hết hàng')).toBeNull()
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

describe('the period', () => {
  let asked: URLSearchParams | undefined
  beforeEach(() => {
    api.on['GET /v1/channels'] = () =>
      page([
        { id: 1, name: 'Website', website: true, productCount: 3 },
        { id: 2, name: 'Cửa hàng', website: false, productCount: 3 },
      ])
    api.on['GET /v1/dashboard/summary'] = (_body, query) => {
      asked = query
      return summary
    }
  })

  it('can be a month, compared with a year ago', async () => {
    const user = userEvent.setup()
    await openApp('/dashboard')
    await choose(user, await screen.findByLabelText('Khoảng thời gian'), 'Tháng này')
    await choose(user, screen.getByLabelText('So sánh'), 'So với năm trước')
    await waitFor(() => expect(asked?.get('compare')).toBe('year'))
    expect(asked?.get('range')).toBe('month')
    expect(await screen.findAllByText('so với năm trước')).toHaveLength(5)
  })

  it('starts from the days on screen when someone picks their own', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/dashboard')
    await choose(user, await screen.findByLabelText('Khoảng thời gian'), 'Tự chọn ngày')
    await screen.findByLabelText('Ngày: từ ngày')
    expect(router.state.location.search).toMatchObject({ from: '2026-12-25', to: '2026-12-26' })
    await choose(user, screen.getByLabelText('Khoảng thời gian'), '7 ngày')
    await waitFor(() => expect(asked?.get('range')).toBe('7d'))
    expect(asked?.has('from')).toBe(false)
  })

  it('is never longer than a year or later than today', () => {
    expect(withinAYear(['2020-01-01', '2026-12-31'], '2026-12-27')).toEqual([
      '2025-12-27',
      '2026-12-27',
    ])
    expect(withinAYear(['2027-01-01', '2027-01-05'], '2026-12-27')).toEqual([
      '2026-12-27',
      '2026-12-27',
    ])
  })

  it('can be of one channel, and so are the orders behind it', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/dashboard')
    await user.click(await screen.findByRole('link', { name: 'Cửa hàng' }))
    await waitFor(() => expect(asked?.get('channelId')).toBe('2'))
    await user.click(screen.getByRole('link', { name: 'Khách không nhận hàng' }))
    await screen.findByRole('link', { name: 'Bỏ lọc Kênh: Cửa hàng' })
    expect(router.state.location.search).toMatchObject({ channelId: 2, delivery: 'refused' })
  })
})

describe('the chart and the best sellers', () => {
  it('can be about the profit, also when it is a loss', async () => {
    const user = userEvent.setup()
    await openApp('/dashboard')
    const kinds = within(await screen.findByRole('group', { name: 'Biểu đồ' }))
    await user.click(kinds.getByRole('link', { name: 'Lãi gộp' }))
    const chart = await screen.findByRole('group', { name: /^Lãi gộp theo ngày/ })
    chart.focus()
    await user.keyboard('{ArrowLeft}')
    expect(
      screen.getByText((text) => text.startsWith('Thứ Sáu, 25/12, 1 đơn hàng: -50.000')),
    ).toBeTruthy()
  })

  it('are sorted by what someone chooses', async () => {
    const user = userEvent.setup()
    await openApp('/dashboard')
    const by = within(await screen.findByRole('group', { name: 'Xếp theo' }))
    const names = () =>
      screen.getAllByRole('link', { name: /^(Đầm|Áo)$/ }).map((a) => a.textContent)
    expect(names()).toEqual(['Đầm', 'Áo'])
    await user.click(by.getByRole('link', { name: 'Số lượng' }))
    await waitFor(() => expect(names()).toEqual(['Áo', 'Đầm']))
    // The cost of the other isn't known.
    await user.click(by.getByRole('link', { name: 'Lãi' }))
    await waitFor(() => expect(names()).toEqual(['Đầm']))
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
    const now = today()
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
