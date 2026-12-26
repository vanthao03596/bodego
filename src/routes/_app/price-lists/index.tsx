import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { priceListsResource } from '../../../features/price-lists/api'
import { describeAdjustment, describeAudience } from '../../../features/price-lists/model'
import type { PriceListRow, PriceListSortKey } from '../../../features/price-lists/model'
import { formatCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/price-lists/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: priceListsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: PriceListsResults,
})

const columns: Array<Column<PriceListRow, PriceListSortKey>> = [
  {
    id: 'name',
    header: 'Name',
    sortKey: 'name',
    cell: (list) => (
      <Link
        to="/price-lists/$priceListId"
        params={{ priceListId: list.id }}
        className="font-medium hover:underline"
      >
        {list.name}
      </Link>
    ),
  },
  {
    id: 'audiences',
    header: 'For',
    cell: ({ audiences }) =>
      audiences.length === 0 ? (
        <span className="text-gray-500 dark:text-gray-400">Nobody yet</span>
      ) : (
        audiences.map(describeAudience).join(', ')
      ),
  },
  {
    id: 'adjustmentBps',
    header: 'Prices',
    sortKey: 'adjustmentBps',
    cell: ({ adjustmentBps }) => describeAdjustment(adjustmentBps),
  },
  {
    id: 'priceCount',
    header: 'Own prices',
    align: 'right',
    cell: ({ priceCount }) => formatCount(priceCount),
  },
]

function PriceListsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Price lists"
      noun={{ one: 'price list', other: 'price lists' }}
      columns={columns}
      rowKey={(list) => list.id}
      sort={{ sort, dir }}
    />
  )
}
