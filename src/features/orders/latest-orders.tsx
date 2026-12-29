import { useQuery } from '@tanstack/react-query'

import { Button } from '../../components/button'
import { DataTable } from '../../components/data-table'
import { RowLink } from '../../components/links'
import { Skeleton } from '../../components/ui'
import { formatDate } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { errorMessage } from '../../lib/utils'
import { ordersResource } from './api'
import { OrderStatus } from './badges'
import type { OrderRow } from './model'
import { m } from '../../lib/text'

interface LatestOrdersProps {
  /** Without it, those of everyone. */
  customerId?: number
  channelId?: number
  count: number
}

/** The latest orders. Loads after the page around it. */
export function LatestOrders({ customerId, channelId, count }: LatestOrdersProps) {
  const { data, error, refetch } = useQuery(
    ordersResource.queries.list({
      customerId,
      channelId,
      sort: 'createdAt',
      dir: 'desc',
      pageSize: count,
    }),
  )
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">{m.orders_latest_orders()}</h2>
      {data ? (
        data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{m.orders_no_orders_yet()}</p>
        ) : (
          <DataTable
            caption={m.orders_latest_orders()}
            rows={data.items}
            rowKey={(order) => order.id}
            columns={[
              {
                id: 'number',
                header: m.order(),
                cell: (order) => (
                  <RowLink to="/orders/$orderId" params={{ orderId: order.id }}>
                    {order.number}
                  </RowLink>
                ),
              },
              ...(customerId === undefined
                ? [
                    {
                      id: 'customer',
                      phone: 'plain' as const,
                      header: m.customer(),
                      cell: (order: OrderRow) => order.customer,
                    },
                  ]
                : []),
              {
                id: 'date',
                phone: 'plain',
                header: m.date(),
                cell: (order) => formatDate(order.createdAt),
              },
              {
                id: 'status',
                phone: 'plain',
                header: m.status(),
                cell: (order) => <OrderStatus order={order} />,
              },
              {
                id: 'total',
                phone: 'aside',
                header: m.total(),
                align: 'right',
                cell: (order) => formatMoney(order.total),
              },
            ]}
          />
        )
      ) : error ? (
        <div role="alert" className="text-sm text-danger">
          <p>{errorMessage(error)}</p>
          <Button className="mt-2" onClick={() => void refetch()}>
            {m.try_again()}
          </Button>
        </div>
      ) : (
        <Skeleton className="h-32" />
      )}
    </section>
  )
}
