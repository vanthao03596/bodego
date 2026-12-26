import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { ordersResource } from '../../../features/orders/api'
import { BulkBar } from './-components/bulk'
import { rememberQueue } from '../../../features/orders/queue'
import { useCanEdit } from '../../../lib/auth/auth'
import { loadQuery } from '../../../lib/route-loading'
import { useListSelection } from '../../../lib/use-list-selection'
import { columns } from './-components/columns'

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
  const canEdit = useCanEdit()
  const selection = useListSelection({ data, search, list: ordersResource.api.list })
  useEffect(() => rememberQueue(data.items.map(({ id }) => id)), [data])
  return (
    <div className="space-y-4">
      <ListResults
        list="orders"
        data={data}
        caption="Đơn hàng"
        noun="đơn hàng"
        columns={columns}
        rowKey={(row) => row.id}
        sort={search}
        selection={canEdit ? { ...selection, label: (order) => order.number } : undefined}
      />
      <BulkBar orders={selection.rows} selection={selection} />
    </div>
  )
}
