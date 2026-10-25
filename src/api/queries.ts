import { queryOptions } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'

import { getCustomer, listCustomers } from './customers'
import type { CustomerListQuery } from './customers'
import { getDashboardStats } from './dashboard'
import { getCustomerOrders, getOrder, getRecentOrders, listOrders } from './orders'
import type { OrderListQuery } from './orders'
import type { DashboardRange } from './types'

/*
 * Query options for every read endpoint. A route builds the ones it needs in
 * its `context` function and both its loader and its components read them from
 * there, so what the loader prefetches is exactly what the components subscribe
 * to. Keys start with the resource name, so `{ queryKey: ['orders'] }` matches
 * every order query.
 */

export const customerQueries = {
  list: (query: CustomerListQuery) =>
    queryOptions({
      queryKey: ['customers', 'list', query],
      queryFn: ({ signal }) => listCustomers(query, { signal }),
    }),
  // A missing record throws `notFound()`, so the loader rejects with it and the
  // route renders its not-found boundary. Components only ever see a customer.
  detail: (id: number) =>
    queryOptions({
      queryKey: ['customers', 'detail', id],
      queryFn: async ({ signal }) => {
        const customer = await getCustomer(id, { signal })
        if (!customer) throw notFound()
        return customer
      },
    }),
}

export const orderQueries = {
  list: (query: OrderListQuery) =>
    queryOptions({
      queryKey: ['orders', 'list', query],
      queryFn: ({ signal }) => listOrders(query, { signal }),
    }),
  detail: (id: number) =>
    queryOptions({
      queryKey: ['orders', 'detail', id],
      queryFn: async ({ signal }) => {
        const order = await getOrder(id, { signal })
        if (!order) throw notFound()
        return order
      },
    }),
  recent: (limit: number) =>
    queryOptions({
      queryKey: ['orders', 'recent', limit],
      queryFn: ({ signal }) => getRecentOrders(limit, { signal }),
    }),
  forCustomer: (customerId: number, limit: number) =>
    queryOptions({
      queryKey: ['orders', 'customer', customerId, limit],
      queryFn: ({ signal }) => getCustomerOrders(customerId, limit, { signal }),
    }),
}

export const dashboardQueries = {
  stats: (range: DashboardRange) =>
    queryOptions({
      queryKey: ['dashboard', 'stats', range],
      queryFn: ({ signal }) => getDashboardStats(range, { signal }),
    }),
}
