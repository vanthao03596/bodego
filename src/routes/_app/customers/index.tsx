import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, Navigate, createFileRoute, redirect } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { customerPageSizes } from '../../../api/customers'
import { customerQueries } from '../../../api/queries'
import type { CustomerSortKey, CustomerWithStats, SortDirection } from '../../../api/types'
import { ButtonLink, SortLink } from '../../../components/links'
import { Pagination } from '../../../components/pagination'
import { CustomerStatusBadge, TierBadge } from '../../../components/status'
import { Avatar, Card, EmptyState, SelectField, Skeleton } from '../../../components/ui'
import { formatCount, formatDate, formatMoney, formatRelative } from '../../../lib/format'
import { ariaSort, nextSort } from '../../../lib/sorting'
import { useIsRefreshing } from '../../../lib/use-is-refreshing'
import { cn } from '../../../lib/utils'

export const Route = createFileRoute('/_app/customers/')({
  // Only the params that change the data. `view` is presentation, so switching
  // between table and cards never refetches.
  loaderDeps: ({ search: { q, status, tier, sort, dir, page, pageSize } }) => ({
    q,
    status,
    tier,
    sort,
    dir,
    page,
    pageSize,
  }),
  context: ({ deps }) => ({ customerListQueryOptions: customerQueries.list(deps) }),
  loader: async ({ context, deps }) => {
    const result = await context.queryClient.query({
      ...context.customerListQueryOptions,
      staleTime: 'static',
    })
    if (result.pageCount > 0 && deps.page > result.pageCount) {
      // A bookmarked page number can outlive the data behind it.
      throw redirect({
        from: '/customers/',
        to: '/customers',
        search: (prev) => ({ ...prev, page: result.pageCount }),
        replace: true,
      })
    }
  },
  pendingComponent: ResultsPending,
  component: CustomerResults,
})

const initialDirection: Record<CustomerSortKey, SortDirection> = {
  name: 'asc',
  createdAt: 'desc',
  lastOrderAt: 'desc',
  totalSpent: 'desc',
}

function CustomerResults() {
  const { customerListQueryOptions } = Route.useRouteContext()
  const {
    data: { items, total, page, pageSize, pageCount },
  } = useSuspenseQuery(customerListQueryOptions)
  const { view } = Route.useSearch()
  const navigate = Route.useNavigate()
  const refreshing = useIsRefreshing()

  // The loader redirects on the first load. This catches a refetch that
  // shrinks the list while it's open, e.g. after a customer is edited.
  if (pageCount > 0 && page > pageCount) {
    return <Navigate from={Route.fullPath} search={(prev) => ({ ...prev, page: pageCount })} replace />
  }

  if (items.length === 0) {
    return (
      <EmptyState
        title="No customers match"
        description="Try a different search, or clear the filters."
        action={
          <ButtonLink
            from={Route.fullPath}
            search={({ view: currentView }) => ({ view: currentView })}
          >
            Clear filters
          </ButtonLink>
        }
      />
    )
  }

  const first = (page - 1) * pageSize + 1
  const last = first + items.length - 1

  return (
    <div className={cn('space-y-4 transition-opacity', refreshing && 'opacity-60')}>
      {view === 'table' ? <CustomersTable customers={items} /> : <CustomerCards customers={items} />}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-gray-600 tabular-nums dark:text-gray-400">
          Showing {formatCount(first)} to {formatCount(last)} of {formatCount(total)} customers
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <SelectField
            label="Rows per page"
            className="flex-row items-center gap-2"
            value={pageSize}
            onChange={(event) => {
              const next = customerPageSizes.find((size) => size === Number(event.target.value))
              if (next) navigate({ search: (prev) => ({ ...prev, pageSize: next, page: 1 }) })
            }}
          >
            {customerPageSizes.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </SelectField>
          <Pagination
            page={page}
            pageCount={pageCount}
            renderLink={(target, props) => (
              <Link {...props} from={Route.fullPath} search={(prev) => ({ ...prev, page: target })} />
            )}
          />
        </div>
      </div>
    </div>
  )
}

function SortableHeader({
  column,
  align = 'left',
  children,
}: {
  column: CustomerSortKey
  align?: 'left' | 'right'
  children: ReactNode
}) {
  const search = Route.useSearch()
  const direction = search.sort === column ? search.dir : false

  return (
    <th
      scope="col"
      aria-sort={ariaSort(direction)}
      className={cn('px-4 py-2.5 font-medium', align === 'right' && 'text-right')}
    >
      <SortLink
        from={Route.fullPath}
        search={(prev) => ({ ...prev, ...nextSort(prev, column, initialDirection[column]), page: 1 })}
        direction={direction}
        resetScroll={false}
      >
        {children}
      </SortLink>
    </th>
  )
}

function CustomersTable({ customers }: { customers: Array<CustomerWithStats> }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-[46rem] text-left text-sm">
        <thead className="border-b border-gray-200 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
          <tr>
            <SortableHeader column="name">Customer</SortableHeader>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Tier
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Status
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">
              Orders
            </th>
            <SortableHeader column="totalSpent" align="right">
              Total spent
            </SortableHeader>
            <SortableHeader column="lastOrderAt">Last order</SortableHeader>
            <SortableHeader column="createdAt">Joined</SortableHeader>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {customers.map((customer) => (
            <tr key={customer.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
              <td className="px-4 py-2.5">
                <div className="flex items-center gap-3">
                  <Avatar name={customer.name} />
                  <div className="min-w-0">
                    <Link
                      to="/customers/$customerId"
                      params={{ customerId: customer.id }}
                      className="font-medium hover:underline"
                    >
                      {customer.name}
                    </Link>
                    <p className="truncate text-gray-500 dark:text-gray-400">{customer.email}</p>
                  </div>
                </div>
              </td>
              <td className="px-4 py-2.5">
                <TierBadge tier={customer.tier} />
              </td>
              <td className="px-4 py-2.5">
                <CustomerStatusBadge status={customer.status} />
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {formatCount(customer.ordersCount)}
              </td>
              <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                {formatMoney(customer.totalSpentCents)}
              </td>
              <td className="px-4 py-2.5 text-gray-600 dark:text-gray-400">
                {customer.lastOrderAt ? formatRelative(customer.lastOrderAt) : 'Never'}
              </td>
              <td className="px-4 py-2.5 text-gray-600 dark:text-gray-400">
                {formatDate(customer.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function CustomerCards({ customers }: { customers: Array<CustomerWithStats> }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {customers.map((customer) => (
        <li key={customer.id}>
          <Card className="relative flex h-full flex-col gap-4 p-4 transition-colors hover:border-gray-300 dark:hover:border-gray-700">
            <div className="flex items-start gap-3">
              <Avatar name={customer.name} />
              <div className="min-w-0 flex-1">
                {/* The stretched link makes the whole card clickable (and preloadable on hover). */}
                <Link
                  to="/customers/$customerId"
                  params={{ customerId: customer.id }}
                  className="font-medium after:absolute after:inset-0 after:rounded-lg"
                >
                  {customer.name}
                </Link>
                <p className="truncate text-sm text-gray-500 dark:text-gray-400">
                  {customer.email}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <TierBadge tier={customer.tier} />
              <CustomerStatusBadge status={customer.status} />
            </div>
            <dl className="mt-auto grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-gray-500 dark:text-gray-400">Total spent</dt>
                <dd className="font-medium tabular-nums">{formatMoney(customer.totalSpentCents)}</dd>
              </div>
              <div>
                <dt className="text-gray-500 dark:text-gray-400">Orders</dt>
                <dd className="font-medium tabular-nums">{formatCount(customer.ordersCount)}</dd>
              </div>
            </dl>
          </Card>
        </li>
      ))}
    </ul>
  )
}

function ResultsPending() {
  return (
    <Card className="divide-y divide-gray-100 dark:divide-gray-800" aria-busy="true">
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3.5 w-56" />
          </div>
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </Card>
  )
}
