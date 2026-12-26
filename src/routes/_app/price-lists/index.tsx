import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { RowLink } from '../../../components/links'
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
    header: 'Tên',
    sortKey: 'name',
    cell: (list) => (
      <RowLink to="/price-lists/$priceListId" params={{ priceListId: list.id }}>
        {list.name}
      </RowLink>
    ),
  },
  {
    id: 'audiences',
    header: 'Áp dụng cho',
    cell: ({ audiences }) =>
      audiences.length === 0 ? (
        <span className="text-gray-500 dark:text-gray-400">Chưa có ai</span>
      ) : (
        audiences.map(describeAudience).join(', ')
      ),
  },
  {
    id: 'adjustmentBps',
    header: 'Mức giá',
    sortKey: 'adjustmentBps',
    cell: ({ adjustmentBps }) => describeAdjustment(adjustmentBps),
  },
  {
    id: 'priceCount',
    header: 'Giá riêng',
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
      caption="Bảng giá"
      noun="bảng giá"
      columns={columns}
      rowKey={(list) => list.id}
      sort={{ sort, dir }}
    />
  )
}
