import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { orderTransitions, updateOrderStatus } from '../../../../api/orders'
import { orderQueries } from '../../../../api/queries'
import type { OrderStatus } from '../../../../api/types'
import { Button } from '../../../../components/button'
import { CloseIcon } from '../../../../components/icons'
import { ButtonLink } from '../../../../components/links'
import { OrderStatusBadge, TierBadge } from '../../../../components/status'
import { Card, Skeleton, Spinner } from '../../../../components/ui'
import { formatCount, formatDateTime, formatMoney } from '../../../../lib/format'
import { orderStatusLabels } from '../../../../lib/labels'
import { parseIdParam } from '../../../../lib/routing'
import { errorMessage } from '../../../../lib/utils'

export const Route = createFileRoute('/_app/orders/_list/$orderId')({
  params: {
    parse: ({ orderId }) => ({ orderId: parseIdParam(orderId) }),
    stringify: ({ orderId }) => ({ orderId: String(orderId) }),
  },
  // Opening another order mounts a fresh panel, so a failed action on one
  // order doesn't leave its error (or spinner) on the next.
  remountDeps: ({ params }) => params.orderId,
  context: ({ params: { orderId } }) => ({ orderQueryOptions: orderQueries.detail(orderId) }),
  // Rejects with `notFound()` for an unknown id. Returned so `head` can use the number.
  loader: ({ context }) =>
    context.queryClient.query({ ...context.orderQueryOptions, staleTime: 'static' }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData ? `Order #${loaderData.id}` : 'Order'} · Acme Admin` }],
  }),
  // These boundaries render inside the panel, so the order list beside it stays usable.
  pendingComponent: OrderPending,
  notFoundComponent: OrderNotFound,
  component: OrderPanel,
})

const actionLabels: Record<OrderStatus, string> = {
  pending: 'Mark as pending',
  paid: 'Mark as paid',
  shipped: 'Mark as shipped',
  delivered: 'Mark as delivered',
  cancelled: 'Cancel order',
  refunded: 'Refund',
}

function OrderPanel() {
  const { orderQueryOptions } = Route.useRouteContext()
  const { data: order } = useSuspenseQuery(orderQueryOptions)
  const queryClient = useQueryClient()
  const transitions = orderTransitions[order.status]

  const changeStatus = useMutation({
    mutationFn: (status: OrderStatus) => updateOrderStatus(order.id, status),
    // A status change moves revenue, customer totals and every order list, so
    // every query is invalidated. Returning the promise keeps the buttons busy
    // until this panel and the list beside it have refetched.
    onSuccess: () => queryClient.invalidateQueries(),
  })

  return (
    <Card>
      <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4 dark:border-gray-800">
        <div>
          <h2 className="text-lg font-semibold tabular-nums">Order #{order.id}</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Placed {formatDateTime(order.createdAt)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <OrderStatusBadge status={order.status} />
          <ButtonLink
            from={Route.fullPath}
            to="/orders"
            // Closing keeps the list exactly as it was.
            search={(prev) => prev}
            resetScroll={false}
            variant="ghost"
            size="sm"
            aria-label="Close order"
          >
            <CloseIcon />
          </ButtonLink>
        </div>
      </div>

      <PanelSection title="Customer">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/customers/$customerId"
            params={{ customerId: order.customer.id }}
            className="font-medium hover:underline"
          >
            {order.customer.name}
          </Link>
          <TierBadge tier={order.customer.tier} />
        </div>
        <p className="text-sm break-all text-gray-600 dark:text-gray-400">{order.customer.email}</p>
        <p className="text-sm text-gray-600 dark:text-gray-400">{order.customer.country}</p>
      </PanelSection>

      <PanelSection title="Items">
        <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-800">
          {order.items.map((item) => (
            <li key={item.sku} className="flex items-baseline gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate">{item.name}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {item.sku} · {formatCount(item.quantity)} x {formatMoney(item.unitPriceCents)}
                </p>
              </div>
              <span className="tabular-nums">{formatMoney(item.unitPriceCents * item.quantity)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-2 space-y-1 border-t border-gray-200 pt-3 text-sm dark:border-gray-800">
          <TotalRow label="Subtotal" value={formatMoney(order.subtotalCents)} />
          <TotalRow
            label="Shipping"
            value={order.shippingCents ? formatMoney(order.shippingCents) : 'Free'}
          />
          <TotalRow label="Total" value={formatMoney(order.totalCents)} strong />
        </dl>
      </PanelSection>

      <PanelSection title="History">
        <ol className="space-y-2 text-sm">
          {order.events.map((event) => (
            <li key={`${event.status}-${event.at}`} className="flex items-center gap-3">
              <span className="size-2 shrink-0 rounded-full bg-gray-300 dark:bg-gray-600" />
              <span className="flex-1">{orderStatusLabels[event.status]}</span>
              <time dateTime={event.at} className="text-gray-500 dark:text-gray-400">
                {formatDateTime(event.at)}
              </time>
            </li>
          ))}
        </ol>
      </PanelSection>

      {transitions.length > 0 && (
        <PanelSection title="Actions">
          <div className="flex flex-wrap gap-2">
            {transitions.map((status) => {
              const destructive = status === 'cancelled' || status === 'refunded'
              return (
                <Button
                  key={status}
                  size="sm"
                  variant={destructive ? 'secondary' : 'primary'}
                  className={destructive ? 'text-red-700 dark:text-red-400' : undefined}
                  disabled={changeStatus.isPending}
                  onClick={() => changeStatus.mutate(status)}
                >
                  {changeStatus.isPending && changeStatus.variables === status && (
                    <Spinner className="size-3.5" />
                  )}
                  {actionLabels[status]}
                </Button>
              )
            })}
          </div>
          {changeStatus.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {errorMessage(changeStatus.error)}
            </p>
          )}
        </PanelSection>
      )}
    </Card>
  )
}

function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 border-b border-gray-200 px-5 py-4 last:border-b-0 dark:border-gray-800">
      <h3 className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
        {title}
      </h3>
      {children}
    </section>
  )
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? 'flex justify-between font-semibold' : 'flex justify-between'}>
      <dt className={strong ? undefined : 'text-gray-600 dark:text-gray-400'}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}

function OrderNotFound() {
  return (
    <Card className="px-5 py-10 text-center">
      <p className="font-medium">Order not found</p>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        There's no order with that number.
      </p>
      <ButtonLink to="/orders" className="mt-4" size="sm">
        Close
      </ButtonLink>
    </Card>
  )
}

function OrderPending() {
  return (
    <Card className="space-y-5 p-5" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-4 w-44" />
      </div>
      <Skeleton className="h-16" />
      <Skeleton className="h-28" />
      <Skeleton className="h-20" />
    </Card>
  )
}
