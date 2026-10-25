import { ApiError, simulate } from './client'
import type { RequestOptions } from './client'
import { db } from './db'
import { paginate, sortBy } from './list'
import type {
  CustomerRef,
  Order,
  OrderDetail,
  OrderSortKey,
  OrderStatus,
  OrderSummary,
  Page,
  SortDirection,
} from './types'

export const ORDERS_PAGE_SIZE = 20

/** Which statuses an order can move to next. Terminal statuses have no transitions. */
export const orderTransitions: Record<OrderStatus, ReadonlyArray<OrderStatus>> = {
  pending: ['paid', 'cancelled'],
  paid: ['shipped', 'refunded'],
  shipped: ['delivered'],
  delivered: ['refunded'],
  cancelled: [],
  refunded: [],
}

export interface OrderListQuery {
  q: string
  status: ReadonlyArray<OrderStatus>
  customer?: number
  sort: OrderSortKey
  dir: SortDirection
  page: number
}

export interface OrderListResult extends Page<OrderSummary> {
  /** The customer named by the `customer` filter, so the UI can label it. */
  customer: CustomerRef | null
}

function customerRef(id: number): CustomerRef {
  const customer = db.customers.find((c) => c.id === id)
  if (!customer) throw new ApiError(`Customer ${id} is missing.`, 500)
  return { id: customer.id, name: customer.name, email: customer.email }
}

function toSummary(order: Order): OrderSummary {
  return {
    id: order.id,
    createdAt: order.createdAt,
    status: order.status,
    totalCents: order.totalCents,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    customer: customerRef(order.customerId),
  }
}

const sortAccessors = {
  createdAt: (order) => order.createdAt,
  total: (order) => order.totalCents,
} satisfies Record<OrderSortKey, (order: OrderSummary) => string | number>

function matchesTerm(order: OrderSummary, term: string) {
  if (!term) return true
  const digits = term.replace(/^#/, '')
  if (/^\d+$/.test(digits)) return String(order.id).startsWith(digits)
  return (
    order.customer.name.toLowerCase().includes(term) ||
    order.customer.email.includes(term)
  )
}

export function listOrders(
  query: OrderListQuery,
  options?: RequestOptions,
): Promise<OrderListResult> {
  return simulate(() => {
    const term = query.q.toLowerCase()
    const rows = db.orders
      .filter(
        (order) =>
          (query.customer === undefined || order.customerId === query.customer) &&
          (query.status.length === 0 || query.status.includes(order.status)),
      )
      .map(toSummary)
      .filter((order) => matchesTerm(order, term))
      .sort(sortBy(sortAccessors, query.sort, query.dir))

    const customer =
      query.customer === undefined
        ? null
        : (db.customers.find((c) => c.id === query.customer) ?? null)

    return {
      ...paginate(rows, query.page, ORDERS_PAGE_SIZE),
      customer: customer && { id: customer.id, name: customer.name, email: customer.email },
    }
  }, options)
}

export function getOrder(id: number, options?: RequestOptions): Promise<OrderDetail | null> {
  return simulate(() => {
    const order = db.orders.find((o) => o.id === id)
    if (!order) return null
    const customer = db.customers.find((c) => c.id === order.customerId)
    if (!customer) throw new ApiError(`Customer ${order.customerId} is missing.`, 500)
    const { customerId: _customerId, ...rest } = order
    return {
      ...rest,
      customer: {
        id: customer.id,
        name: customer.name,
        email: customer.email,
        tier: customer.tier,
        country: customer.country,
      },
    }
  }, options)
}

export function getCustomerOrders(
  customerId: number,
  limit: number,
  options?: RequestOptions,
): Promise<Array<OrderSummary>> {
  return simulate(
    () =>
      db.orders
        .filter((order) => order.customerId === customerId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map(toSummary),
    options,
  )
}

export function getRecentOrders(
  limit: number,
  options?: RequestOptions,
): Promise<Array<OrderSummary>> {
  // Slower than the other dashboard data on purpose, to show deferred loading:
  // the dashboard renders without waiting for it.
  return simulate(() => db.orders.slice(-limit).reverse().map(toSummary), {
    ...options,
    extraLatency: 900,
  })
}

export function updateOrderStatus(
  id: number,
  status: OrderStatus,
  options?: RequestOptions,
): Promise<Order> {
  return simulate(() => {
    const order = db.orders.find((o) => o.id === id)
    if (!order) throw new ApiError(`Order #${id} no longer exists.`, 404)
    if (!orderTransitions[order.status].includes(status)) {
      throw new ApiError(`Order #${id} can't move from ${order.status} to ${status}.`, 409)
    }
    order.status = status
    order.events.push({ status, at: new Date().toISOString() })
    return order
  }, options)
}
