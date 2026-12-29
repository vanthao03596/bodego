import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { inventoryResource } from '../../../features/inventory/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/inventory/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: inventoryResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: InventoryResults,
})

function InventoryResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      list="inventory"
      data={data}
      caption={t('Tồn kho')}
      noun={t('mặt hàng // noun')}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
