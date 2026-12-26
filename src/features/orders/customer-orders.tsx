import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { Button } from '../../components/button'
import { DataTable } from '../../components/data-table'
import { Skeleton } from '../../components/ui'
import { formatDate } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { errorMessage } from '../../lib/utils'
import { ordersResource } from './api'
import { FinancialBadge, FulfillmentBadge } from './badges'

/** The latest orders of one customer. Loads after the page around it. */
export function CustomerOrders({ customerId }: { customerId: number }) {
  const { data, error, refetch } = useQuery(
    ordersResource.queries.list({ customerId, pageSize: 10 }),
  )
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">Latest orders</h2>
      {data ? (
        data.items.length === 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">No orders yet.</p>
        ) : (
          <DataTable
            caption="Latest orders"
            rows={data.items}
            rowKey={(order) => order.id}
            columns={[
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
              { id: 'date', header: 'Date', cell: (order) => formatDate(order.createdAt) },
              {
                id: 'payment',
                header: 'Payment',
                cell: (order) => <FinancialBadge status={order.financialStatus} />,
              },
              {
                id: 'shipping',
                header: 'Shipping',
                cell: (order) => <FulfillmentBadge status={order.fulfillmentStatus} />,
              },
              {
                id: 'total',
                header: 'Total',
                align: 'right',
                cell: (order) => formatMoney(order.total),
              },
            ]}
          />
        )
      ) : error ? (
        <div role="alert" className="text-sm text-red-600 dark:text-red-400">
          <p>{errorMessage(error)}</p>
          <Button size="sm" className="mt-2" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <Skeleton className="h-32" />
      )}
    </section>
  )
}
