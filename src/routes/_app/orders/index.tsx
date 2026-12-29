import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { orderActionPermissions, ordersResource } from '../../../features/orders/api'
import { BulkBar } from './-components/bulk'
import { OrderPeek } from './-components/peek'
import type { OrderRow } from '../../../features/orders/model'
import { rememberQueue } from '../../../features/orders/queue'
import { usePermissions } from '../../../lib/auth/auth'
import { loadQuery } from '../../../lib/route-loading'
import { useListSelection } from '../../../lib/use-list-selection'
import { useOrderColumns } from './-components/columns'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/orders/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: ordersResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: OrdersResults,
})

function OrdersResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const search = Route.useSearch()
  const [peeking, setPeeking] = useState<OrderRow | null>(null)
  const can = usePermissions()
  const columns = useOrderColumns()
  const canAct = orderActionPermissions.some(can)
  const selection = useListSelection({ data, search, list: ordersResource.api.list })
  useEffect(() => rememberQueue(data.items.map(({ id }) => id)), [data])
  return (
    <div className="space-y-4">
      <ListResults
        list="orders"
        data={data}
        caption={t('Đơn hàng')}
        noun={t('đơn hàng // noun')}
        columns={columns}
        rowKey={(row) => row.id}
        sort={search}
        peek={{
          open: peeking?.id ?? null,
          onOpen: setPeeking,
          label: (order) => order.number,
        }}
        selection={canAct ? { ...selection, label: (order) => order.number } : undefined}
      />
      <OrderPeek order={peeking} orders={data.items} onChange={setPeeking} />
      <BulkBar orders={selection.rows} selection={selection} />
    </div>
  )
}
