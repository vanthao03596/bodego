import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, Navigate, Outlet, createFileRoute, redirect } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { orderQueries } from '../../../api/queries'
import type { OrderSortKey, SortDirection } from '../../../api/types'
import { CloseIcon } from '../../../components/icons'
import { ButtonLink, SortLink } from '../../../components/links'
import { Pagination } from '../../../components/pagination'
import { OrderStatusBadge } from '../../../components/status'
import { Card, EmptyState, Skeleton } from '../../../components/ui'
import { formatCount, formatDateTime, formatMoney } from '../../../lib/format'
import { ariaSort, nextSort } from '../../../lib/sorting'
import { useIsRefreshing } from '../../../lib/use-is-refreshing'
import { cn } from '../../../lib/utils'

/**
 * Pathless layout under `/orders`: it owns the list data, and the selected
 * order renders in its <Outlet />. A slow reload shows this route's pending
 * skeleton while the toolbar above (in the parent route) stays interactive.
 */
export const Route = createFileRoute('/_app/orders/_list')({
  loaderDeps: ({ search: { q, status, customer, sort, dir, page } }) => ({
    q,
    status,
    customer,
    sort,
    dir,
    page,
  }),
  context: ({ deps }) => ({ orderListQueryOptions: orderQueries.list(deps) }),
  loader: async ({ context, deps }) => {
    const result = await context.queryClient.query({
      ...context.orderListQueryOptions,
      staleTime: 'static',
    })
    if (result.pageCount > 0 && deps.page > result.pageCount) {
      throw redirect({
        from: '/orders',
        to: '/orders',
        search: (prev) => ({ ...prev, page: result.pageCount }),
        replace: true,
      })
    }
  },
  pendingComponent: OrdersListPending,
  component: OrdersList,
})

const initialDirection: Record<OrderSortKey, SortDirection> = { createdAt: 'desc', total: 'desc' }

function OrdersList() {
  const { orderListQueryOptions } = Route.useRouteContext()
  const {
    data: { items, total, page, pageCount, customer },
  } = useSuspenseQuery(orderListQueryOptions)
  const refreshing = useIsRefreshing()

  // The loader redirects on the first load. This catches a refetch that
  // shrinks the list while it's open, e.g. after a status change.
  if (pageCount > 0 && page > pageCount) {
    return <Navigate from={Route.fullPath} search={(prev) => ({ ...prev, page: pageCount })} replace />
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section
        aria-label="Order list"
        className={cn('min-w-0 space-y-3 transition-opacity', refreshing && 'opacity-60')}
      >
        {customer && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-gray-600 dark:text-gray-400">Showing orders for</span>
            <Link
              to="/customers/$customerId"
              params={{ customerId: customer.id }}
              className="font-medium hover:underline"
            >
              {customer.name}
            </Link>
            <ButtonLink
              from={Route.fullPath}
              search={(prev) => ({ ...prev, customer: undefined, page: 1 })}
              variant="ghost"
              size="sm"
              resetScroll={false}
            >
              <CloseIcon className="size-3.5" />
              All customers
            </ButtonLink>
          </div>
        )}

        {items.length === 0 ? (
          <EmptyState
            title="No orders match"
            description="Try another search or status."
            action={
              <ButtonLink from={Route.fullPath} search={({ sort, dir }) => ({ sort, dir })}>
                Clear filters
              </ButtonLink>
            }
          />
        ) : (
          <>
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="border-b border-gray-200 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Order
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Customer
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Status
                    </th>
                    <SortableHeader column="createdAt">Placed</SortableHeader>
                    <SortableHeader column="total" align="right">
                      Total
                    </SortableHeader>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {items.map((order) => (
                    <tr
                      key={order.id}
                      // The row lights up when its link is the active route.
                      className="relative hover:bg-gray-50 has-data-[status=active]:bg-blue-50 dark:hover:bg-gray-800/50 dark:has-data-[status=active]:bg-blue-950/50"
                    >
                      <td className="px-4 py-2.5">
                        {/* Stretched over the row. Keeps the list's search params, so filters survive. */}
                        <Link
                          from={Route.fullPath}
                          to="/orders/$orderId"
                          params={{ orderId: order.id }}
                          search={(prev) => prev}
                          resetScroll={false}
                          className="font-medium tabular-nums after:absolute after:inset-0"
                        >
                          #{order.id}
                        </Link>
                      </td>
                      <td className="max-w-48 px-4 py-2.5">
                        <p className="truncate">{order.customer.name}</p>
                        <p className="truncate text-gray-500 dark:text-gray-400">
                          {order.customer.email}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <OrderStatusBadge status={order.status} />
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-gray-600 dark:text-gray-400">
                        {formatDateTime(order.createdAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                        {formatMoney(order.totalCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-gray-600 tabular-nums dark:text-gray-400">
                {formatCount(total)} {total === 1 ? 'order' : 'orders'}
              </p>
              <Pagination
                page={page}
                pageCount={pageCount}
                renderLink={(target, props) => (
                  <Link {...props} from={Route.fullPath} search={(prev) => ({ ...prev, page: target })} />
                )}
              />
            </div>
          </>
        )}
      </section>

      <aside className="order-first lg:sticky lg:top-20 lg:order-none">
        <Outlet />
      </aside>
    </div>
  )
}

function SortableHeader({
  column,
  align = 'left',
  children,
}: {
  column: OrderSortKey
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

function OrdersListPending() {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]" aria-busy="true">
      <Card className="divide-y divide-gray-100 dark:divide-gray-800">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="flex items-center gap-4 px-4 py-3.5">
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </Card>
      <Skeleton className="hidden h-64 lg:block" />
    </div>
  )
}
