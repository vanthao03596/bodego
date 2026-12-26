import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import type { Key } from 'react'

import type { Column } from '../../../components/data-table'
import { RowLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { ordersResource } from '../../../features/orders/api'
import { OrderStatus } from '../../../features/orders/badges'
import { BulkBar } from './-components/bulk'
import type { OrderRow, OrderSortKey } from '../../../features/orders/model'
import { rememberQueue } from '../../../features/orders/queue'
import { QuickView } from './-components/quick-view'
import { useCanEdit } from '../../../lib/auth/auth'
import { formatDateTime, formatPhone } from '../../../lib/format'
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
    header: 'Đơn hàng',
    cell: (order) => (
      <RowLink to="/orders/$orderId" params={{ orderId: order.id }}>
        {order.number}
      </RowLink>
    ),
  },
  {
    id: 'createdAt',
    phone: 'plain',
    header: 'Ngày',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    cell: (order) => formatDateTime(order.createdAt),
  },
  {
    id: 'customer',
    phone: 'plain',
    header: 'Khách hàng',
    sortKey: 'customer',
    cell: ({ customer, phone }) => (
      <span className="gap-x-2 md:flex md:flex-wrap">
        {customer}
        {phone && phone !== customer && (
          <span className="block text-muted-foreground tabular-nums">{formatPhone(phone)}</span>
        )}
      </span>
    ),
  },
  {
    id: 'status',
    phone: 'plain',
    header: 'Trạng thái',
    cell: (order) => <OrderStatus order={order} />,
  },
  {
    id: 'items',
    header: 'Số lượng',
    align: 'right',
    cell: (order) => <QuickView order={order} />,
  },
  {
    id: 'total',
    phone: 'aside',
    header: 'Tổng cộng',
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
  const canEdit = useCanEdit()
  const [selected, setSelected] = useState<ReadonlySet<Key>>(new Set())
  useEffect(() => rememberQueue(data.items.map(({ id }) => id)), [data])
  return (
    <div className="space-y-4">
      <ListResults
        data={data}
        caption="Đơn hàng"
        noun="đơn hàng"
        columns={columns}
        rowKey={(row) => row.id}
        sort={{ sort, dir }}
        selection={
          canEdit
            ? { keys: selected, onChange: setSelected, label: (order) => order.number }
            : undefined
        }
      />
      {/* Only orders that are on screen count, not those of another page or filter. */}
      <BulkBar
        orders={data.items.filter(({ id }) => selected.has(id))}
        onClear={() => setSelected(new Set())}
      />
    </div>
  )
}
