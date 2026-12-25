import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { ListResults } from '../../../components/list'
import { Badge, ListSkeleton } from '../../../components/ui'
import { ordersResource } from '../../../features/orders/api'
import { FinancialBadge, FulfillmentBadge, ReturnBadge } from '../../../features/orders/badges'
import type { OrderRow, OrderSortKey } from '../../../features/orders/model'
import { formatCount, formatDateTime } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/orders/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: ordersResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: OrdersResults,
})

const columns: Array<Column<OrderRow, OrderSortKey>> = [
  {
    id: 'number',
    header: 'Order',
    cell: (order) => (
      <Link
        to="/orders/$orderId"
        params={{ orderId: order.id }}
        className="font-medium hover:underline"
      >
        {order.number}
      </Link>
    ),
  },
  {
    id: 'createdAt',
    header: 'Date',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: (order) => formatDateTime(order.createdAt),
  },
  { id: 'customer', header: 'Customer', sortKey: 'customer', cell: (order) => order.customer },
  {
    id: 'status',
    header: 'Status',
    cell: (order) => (
      <span className="flex flex-wrap gap-1">
        {order.cancelledAt ? (
          <Badge tone="red">Cancelled</Badge>
        ) : (
          <>
            <FinancialBadge status={order.financialStatus} />
            <FulfillmentBadge status={order.fulfillmentStatus} />
          </>
        )}
        <ReturnBadge status={order.returnStatus} />
      </span>
    ),
  },
  {
    id: 'items',
    header: 'Items',
    align: 'right',
    cell: (order) => formatCount(order.itemCount),
  },
  {
    id: 'total',
    header: 'Total',
    sortKey: 'total',
    sortFirst: 'desc',
    align: 'right',
    cell: (order) => formatMoney(order.total),
  },
]

function OrdersResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Orders"
      noun={{ one: 'order', other: 'orders' }}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
