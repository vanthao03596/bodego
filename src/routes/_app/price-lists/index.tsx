import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { priceListsResource } from '../../../features/price-lists/api'
import { loadQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/price-lists/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: priceListsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: PriceListsResults,
})

function PriceListsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      list="price-lists"
      data={data}
      caption={t('Bảng giá')}
      noun={t('bảng giá // noun')}
      columns={columns}
      rowKey={(list) => list.id}
      sort={{ sort, dir }}
    />
  )
}
