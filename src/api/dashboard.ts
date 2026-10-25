import { simulate } from './client'
import type { RequestOptions } from './client'
import { NOW, countsAsRevenue, db } from './db'
import type { CustomerRef, DashboardRange } from './types'

export const rangeDays: Record<DashboardRange, number> = { '7d': 7, '30d': 30, '90d': 90 }

export interface Kpi {
  current: number
  previous: number
}

export interface DailyPoint {
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string
  revenueCents: number
  orders: number
}

export interface TopCustomer extends CustomerRef {
  revenueCents: number
  orders: number
}

export interface DashboardStats {
  kpis: {
    revenueCents: Kpi
    orders: Kpi
    averageOrderCents: Kpi
    newCustomers: Kpi
  }
  daily: Array<DailyPoint>
  topCustomers: Array<TopCustomer>
}

/** Local midnight `offset` days from today. Uses calendar math so DST shifts can't skew buckets. */
function startOfDay(offset: number) {
  const date = new Date(NOW)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() + offset)
  return date
}

function toDateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function summarize(from: number, to: number) {
  let revenueCents = 0
  let paidOrders = 0
  let orders = 0
  for (const order of db.orders) {
    const at = Date.parse(order.createdAt)
    if (at < from || at >= to) continue
    orders++
    if (countsAsRevenue(order.status)) {
      revenueCents += order.totalCents
      paidOrders++
    }
  }
  const newCustomers = db.customers.filter((customer) => {
    const at = Date.parse(customer.createdAt)
    return at >= from && at < to
  }).length

  return {
    revenueCents,
    orders,
    averageOrderCents: paidOrders ? Math.round(revenueCents / paidOrders) : 0,
    newCustomers,
  }
}

export function getDashboardStats(
  range: DashboardRange,
  options?: RequestOptions,
): Promise<DashboardStats> {
  return simulate(() => {
    const days = rangeDays[range]
    // Windows are whole calendar days and include today.
    const end = startOfDay(1).getTime()
    const start = startOfDay(1 - days).getTime()
    const previousStart = startOfDay(1 - days * 2).getTime()

    const current = summarize(start, end)
    const previous = summarize(previousStart, start)

    const daily: Array<DailyPoint> = Array.from({ length: days }, (_, index) => ({
      date: toDateKey(startOfDay(1 - days + index)),
      revenueCents: 0,
      orders: 0,
    }))
    const byDate = new Map(daily.map((point) => [point.date, point]))
    const spend = new Map<number, { revenueCents: number; orders: number }>()

    for (const order of db.orders) {
      const at = Date.parse(order.createdAt)
      if (at < start || at >= end) continue
      const point = byDate.get(toDateKey(new Date(at)))
      if (point) point.orders++
      if (!countsAsRevenue(order.status)) continue
      if (point) point.revenueCents += order.totalCents
      const entry = spend.get(order.customerId) ?? { revenueCents: 0, orders: 0 }
      entry.revenueCents += order.totalCents
      entry.orders++
      spend.set(order.customerId, entry)
    }

    const topCustomers = [...spend.entries()]
      .sort(([, a], [, b]) => b.revenueCents - a.revenueCents)
      .slice(0, 5)
      .flatMap(([id, totals]) => {
        const customer = db.customers.find((c) => c.id === id)
        return customer
          ? [{ id, name: customer.name, email: customer.email, ...totals }]
          : []
      })

    return {
      kpis: {
        revenueCents: { current: current.revenueCents, previous: previous.revenueCents },
        orders: { current: current.orders, previous: previous.orders },
        averageOrderCents: {
          current: current.averageOrderCents,
          previous: previous.averageOrderCents,
        },
        newCustomers: { current: current.newCustomers, previous: previous.newCustomers },
      },
      daily,
      topCustomers,
    }
  }, options)
}
