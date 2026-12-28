import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { purchaseOrdersResource } from '../../../features/purchase-orders/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/purchase-orders/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: purchaseOrdersResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: PurchaseOrdersResults,
})

function PurchaseOrdersResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      list="purchase-orders"
      data={data}
      caption={t('Đơn nhập hàng')}
      noun={t('đơn nhập // noun')}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
