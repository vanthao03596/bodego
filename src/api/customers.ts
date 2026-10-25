import { ApiError, simulate } from './client'
import type { RequestOptions } from './client'
import { countsAsRevenue, db } from './db'
import { paginate, sortBy } from './list'
import type {
  Customer,
  CustomerSortKey,
  CustomerStats,
  CustomerStatus,
  CustomerTier,
  CustomerWithStats,
  Page,
  SortDirection,
} from './types'

export const customerPageSizes = [10, 25, 50] as const
export type CustomerPageSize = (typeof customerPageSizes)[number]

export interface CustomerListQuery {
  q: string
  status?: CustomerStatus
  tier?: CustomerTier
  sort: CustomerSortKey
  dir: SortDirection
  page: number
  pageSize: CustomerPageSize
}

export type CustomerPatch = Pick<Customer, 'name' | 'email' | 'tier' | 'status'>

function statsByCustomer() {
  const stats = new Map<number, CustomerStats>()
  for (const order of db.orders) {
    const entry = stats.get(order.customerId) ?? {
      ordersCount: 0,
      totalSpentCents: 0,
      lastOrderAt: null,
    }
    entry.ordersCount++
    if (countsAsRevenue(order.status)) entry.totalSpentCents += order.totalCents
    if (!entry.lastOrderAt || order.createdAt > entry.lastOrderAt) {
      entry.lastOrderAt = order.createdAt
    }
    stats.set(order.customerId, entry)
  }
  return stats
}

const emptyStats: CustomerStats = { ordersCount: 0, totalSpentCents: 0, lastOrderAt: null }

const sortAccessors = {
  name: (c) => c.name,
  createdAt: (c) => c.createdAt,
  lastOrderAt: (c) => c.lastOrderAt,
  totalSpent: (c) => c.totalSpentCents,
} satisfies Record<CustomerSortKey, (customer: CustomerWithStats) => string | number | null>

export function listCustomers(
  query: CustomerListQuery,
  options?: RequestOptions,
): Promise<Page<CustomerWithStats>> {
  return simulate(() => {
    const term = query.q.toLowerCase()
    const stats = statsByCustomer()
    const rows = db.customers
      .filter(
        (customer) =>
          (!query.status || customer.status === query.status) &&
          (!query.tier || customer.tier === query.tier) &&
          (!term ||
            customer.name.toLowerCase().includes(term) ||
            customer.email.includes(term)),
      )
      .map((customer) => ({ ...customer, ...(stats.get(customer.id) ?? emptyStats) }))
      .sort(sortBy(sortAccessors, query.sort, query.dir))

    return paginate(rows, query.page, query.pageSize)
  }, options)
}

export function getCustomer(
  id: number,
  options?: RequestOptions,
): Promise<CustomerWithStats | null> {
  return simulate(() => {
    const customer = db.customers.find((c) => c.id === id)
    if (!customer) return null
    return { ...customer, ...(statsByCustomer().get(id) ?? emptyStats) }
  }, options)
}

export function updateCustomer(
  id: number,
  patch: CustomerPatch,
  options?: RequestOptions,
): Promise<Customer> {
  return simulate(() => {
    const customer = db.customers.find((c) => c.id === id)
    if (!customer) throw new ApiError(`Customer ${id} no longer exists.`, 404)
    const emailTaken = db.customers.some((c) => c.id !== id && c.email === patch.email)
    if (emailTaken) throw new ApiError(`${patch.email} belongs to another customer.`, 409)
    Object.assign(customer, patch)
    return customer
  }, options)
}
