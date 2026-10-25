import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { orderSortKeys, orderStatuses, sortDirections } from '../../../api/types'
import { ButtonLink, FilterChipLink } from '../../../components/links'
import { SearchInput } from '../../../components/search-input'
import { PageHeader } from '../../../components/ui'
import { orderStatusLabels } from '../../../lib/labels'

/*
 * Orders is a master-detail view. The URL holds both the list state and the
 * selected order: `/orders/10423?status=["paid"]&page=2` reopens exactly that.
 *
 * Route layout:
 *   orders/route.tsx          search schema + toolbar (this file, stays mounted)
 *   orders/_list.tsx          pathless: loads the page of orders, renders list + <Outlet />
 *   orders/_list/index.tsx    "select an order" placeholder
 *   orders/_list/$orderId.tsx the detail panel, with its own pending/error/not-found UI
 */

const searchDefaults = { q: '', sort: 'createdAt', dir: 'desc', page: 1 } as const

const ordersSearchSchema = z.object({
  q: z.string().trim().max(100).default(searchDefaults.q).catch(searchDefaults.q),
  status: z.array(z.enum(orderStatuses)).default([]).catch([]),
  /** Set when arriving from a customer's page. */
  customer: z.number().int().positive().optional().catch(undefined),
  sort: z.enum(orderSortKeys).default(searchDefaults.sort).catch(searchDefaults.sort),
  dir: z.enum(sortDirections).default(searchDefaults.dir).catch(searchDefaults.dir),
  page: z.number().int().min(1).default(searchDefaults.page).catch(searchDefaults.page),
})

export const Route = createFileRoute('/_app/orders')({
  validateSearch: ordersSearchSchema,
  search: { middlewares: [stripSearchParams({ ...searchDefaults, status: [] })] },
  head: () => ({ meta: [{ title: 'Orders · Acme Admin' }] }),
  component: OrdersLayout,
})

function OrdersLayout() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders"
        description="Filter the list and open any order beside it. Both live in the URL."
      />
      <Toolbar />
      <Outlet />
    </div>
  )
}

function Toolbar() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const filtered = search.q !== '' || search.status.length > 0 || search.customer !== undefined

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <SearchInput
        label="Search"
        placeholder="Order number, name or email"
        value={search.q}
        className="w-full sm:w-72"
        onSearch={(q) =>
          navigate({ search: (prev) => ({ ...prev, q, page: 1 }), replace: true, resetScroll: false })
        }
      />
      <div role="group" aria-label="Filter by status" className="flex flex-wrap items-center gap-1.5 pb-0.5">
        {orderStatuses.map((status) => {
          const selected = search.status.includes(status)
          return (
            <FilterChipLink
              key={status}
              from={Route.fullPath}
              search={(prev) => ({
                ...prev,
                status: selected
                  ? prev.status.filter((value) => value !== status)
                  : [...prev.status, status],
                page: 1,
              })}
              selected={selected}
              resetScroll={false}
            >
              {orderStatusLabels[status]}
            </FilterChipLink>
          )
        })}
      </div>
      {filtered && (
        <ButtonLink
          from={Route.fullPath}
          search={({ sort, dir }) => ({ sort, dir })}
          variant="ghost"
          resetScroll={false}
        >
          Clear filters
        </ButtonLink>
      )}
    </div>
  )
}
