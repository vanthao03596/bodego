import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import type { Key } from 'react'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { ordersResource } from '../../../features/orders/api'
import { BulkBar } from './-components/bulk'
import { rememberQueue } from '../../../features/orders/queue'
import { useCanEdit } from '../../../lib/auth/auth'
import { loadQuery } from '../../../lib/route-loading'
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
  const { sort, dir } = Route.useSearch()
  const canEdit = useCanEdit()
  const [selected, setSelected] = useState<ReadonlySet<Key>>(new Set())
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
