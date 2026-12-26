import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { inventoryResource } from '../../../features/inventory/api'
import type { InventorySortKey, StockRow } from '../../../features/inventory/model'
import { variantName } from '../../../features/products/model'
import { formatCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/inventory/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: inventoryResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: InventoryResults,
})

const columns: Array<Column<StockRow, InventorySortKey>> = [
  {
    id: 'product',
    header: 'Product',
    sortKey: 'product',
    cell: (item) => (
      <Link
        to="/inventory/$itemId"
        params={{ itemId: item.id }}
        className="font-medium hover:underline"
      >
        {variantName(item.productTitle, item.variantTitle)}
      </Link>
    ),
  },
  {
    id: 'sku',
    header: 'SKU',
    sortKey: 'sku',
    className: 'text-gray-600 dark:text-gray-400',
    cell: (item) => item.sku,
  },
  {
    id: 'available',
    header: 'Available',
    sortKey: 'available',
    align: 'right',
    cell: (item) => (
      <span className={item.available <= 0 ? 'text-red-700 dark:text-red-400' : undefined}>
        {formatCount(item.available)}
      </span>
    ),
  },
  {
    id: 'committed',
    header: 'To ship',
    align: 'right',
    cell: (item) => formatCount(item.committed),
  },
  {
    id: 'onHand',
    header: 'On hand',
    sortKey: 'onHand',
    sortFirst: 'desc',
    align: 'right',
    cell: (item) => formatCount(item.onHand),
  },
  {
    id: 'incoming',
    header: 'Incoming',
    align: 'right',
    cell: (item) => formatCount(item.incoming),
  },
]

function InventoryResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Inventory"
      noun={{ one: 'item', other: 'items' }}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
