import { useQuery } from '@tanstack/react-query'

import { Button } from '../../components/button'
import { DataTable } from '../../components/data-table'
import { RowLink } from '../../components/links'
import { Skeleton } from '../../components/ui'
import { formatDate } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { errorMessage } from '../../lib/utils'
import { ordersResource } from './api'
import { FinancialBadge, FulfillmentBadge } from './badges'

/** The latest orders of one customer. Loads after the page around it. */
export function CustomerOrders({ customerId }: { customerId: number }) {
  const { data, error, refetch } = useQuery(
    ordersResource.queries.list({ customerId, sort: 'createdAt', dir: 'desc', pageSize: 10 }),
  )
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">Đơn hàng gần đây</h2>
      {data ? (
        data.items.length === 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">Chưa có đơn hàng nào.</p>
        ) : (
          <DataTable
            caption="Đơn hàng gần đây"
            rows={data.items}
            rowKey={(order) => order.id}
            columns={[
              {
                id: 'number',
                header: 'Đơn hàng',
                cell: (order) => (
                  <RowLink to="/orders/$orderId" params={{ orderId: order.id }}>
                    {order.number}
                  </RowLink>
                ),
              },
              { id: 'date', header: 'Ngày', cell: (order) => formatDate(order.createdAt) },
              {
                id: 'payment',
                header: 'Thanh toán',
                cell: (order) => <FinancialBadge status={order.financialStatus} />,
              },
              {
                id: 'shipping',
                header: 'Vận chuyển',
                cell: (order) => <FulfillmentBadge status={order.fulfillmentStatus} />,
              },
              {
                id: 'total',
                header: 'Tổng cộng',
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
            Thử lại
          </Button>
        </div>
      ) : (
        <Skeleton className="h-32" />
      )}
    </section>
  )
}
