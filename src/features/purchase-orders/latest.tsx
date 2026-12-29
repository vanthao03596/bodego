import { useQuery } from '@tanstack/react-query'

import { Button } from '../../components/button'
import { DataTable } from '../../components/data-table'
import { RowLink } from '../../components/links'
import { Badge, Skeleton } from '../../components/ui'
import { formatCount, formatDate } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { errorMessage } from '../../lib/utils'
import { purchaseOrdersResource } from './api'
import { purchaseStatusLabels, purchaseStatusTones } from './model'
import { m } from '../../lib/text'

/** The latest orders from a supplier. Loads after the page around it. */
export function LatestPurchaseOrders({ supplierId, count }: { supplierId: number; count: number }) {
  const { data, error, refetch } = useQuery(
    purchaseOrdersResource.queries.list({
      supplierId,
      sort: 'createdAt',
      dir: 'desc',
      pageSize: count,
    }),
  )
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">{m.purchase_orders_latest_purchase_orders()}</h2>
      {data ? (
        data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {m.purchase_orders_no_purchase_orders_yet()}
          </p>
        ) : (
          <DataTable
            caption={m.purchase_orders_latest_purchase_orders()}
            rows={data.items}
            rowKey={(order) => order.id}
            columns={[
              {
                id: 'name',
                header: m.purchase_order(),
                cell: ({ id, name }) => (
                  <RowLink to="/purchase-orders/$orderId" params={{ orderId: id }}>
                    {name}
                  </RowLink>
                ),
              },
              {
                id: 'date',
                phone: 'plain',
                header: m.created(),
                cell: ({ createdAt }) => formatDate(createdAt),
              },
              {
                id: 'status',
                phone: 'plain',
                header: m.status(),
                cell: ({ status }) => (
                  <Badge tone={purchaseStatusTones[status]}>{purchaseStatusLabels[status]}</Badge>
                ),
              },
              {
                id: 'received',
                header: m.received(),
                align: 'right',
                cell: ({ received, quantity }) =>
                  `${formatCount(received)}/${formatCount(quantity)}`,
              },
              {
                id: 'total',
                phone: 'aside',
                header: m.total(),
                align: 'right',
                cell: ({ total }) => formatMoney(total),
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
