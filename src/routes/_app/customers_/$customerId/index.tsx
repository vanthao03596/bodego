import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { orderQueries } from '../../../../api/queries'
import { ButtonLink } from '../../../../components/links'
import { OrderStatusBadge } from '../../../../components/status'
import { Card, CardHeader, Skeleton } from '../../../../components/ui'
import { formatCount, formatDate, formatMoney } from '../../../../lib/format'
import { customerTierLabels } from '../../../../lib/labels'

export const Route = createFileRoute('/_app/customers_/$customerId/')({
  // `customerId` is already a number here: params are parsed by the parent route.
  context: ({ params: { customerId } }) => ({
    customerOrdersQueryOptions: orderQueries.forCustomer(customerId, 6),
  }),
  loader: async ({ context }) => {
    await context.queryClient.query({ ...context.customerOrdersQueryOptions, staleTime: 'static' })
  },
  pendingComponent: OverviewPending,
  component: CustomerOverview,
})

function CustomerOverview() {
  // `customerQueryOptions` comes from the parent route's context.
  const { customerQueryOptions, customerOrdersQueryOptions } = Route.useRouteContext()
  const { data: customer } = useSuspenseQuery(customerQueryOptions)
  const { data: orders } = useSuspenseQuery(customerOrdersQueryOptions)

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader
          title="Recent orders"
          actions={
            customer.ordersCount > 0 && (
              // A typed link into another section, pre-filtered through its search schema.
              <ButtonLink to="/orders" search={{ customer: customer.id }} size="sm">
                View all {formatCount(customer.ordersCount)}
              </ButtonLink>
            )
          }
        />
        {orders.length === 0 ? (
          <p className="px-5 py-8 text-sm text-gray-600 dark:text-gray-400">No orders yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100 px-5 pb-2 dark:divide-gray-800">
            {orders.map((order) => (
              <li key={order.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <Link
                    to="/orders/$orderId"
                    params={{ orderId: order.id }}
                    search={{ customer: customer.id }}
                    className="font-medium hover:underline"
                  >
                    #{order.id}
                  </Link>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {formatDate(order.createdAt)} · {formatCount(order.itemCount)}{' '}
                    {order.itemCount === 1 ? 'item' : 'items'}
                  </p>
                </div>
                <OrderStatusBadge status={order.status} />
                <span className="w-24 text-right text-sm font-medium tabular-nums">
                  {formatMoney(order.totalCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Details" />
        <dl className="grid gap-3 px-5 pt-3 pb-5 text-sm">
          <Detail label="Email" value={customer.email} />
          <Detail label="Country" value={customer.country} />
          <Detail label="Tier" value={customerTierLabels[customer.tier]} />
          <Detail label="Customer ID" value={String(customer.id)} />
        </dl>
      </Card>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="mt-0.5 break-all">{value}</dd>
    </div>
  )
}

function OverviewPending() {
  return (
    <Card className="space-y-4 p-5" aria-busy="true">
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-10" />
      ))}
    </Card>
  )
}
