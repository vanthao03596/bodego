import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { collectionsResource } from '../../../features/collections/api'
import type { CollectionRow, CollectionSortKey } from '../../../features/collections/model'
import { formatCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/collections/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: collectionsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: CollectionsResults,
})

const columns: Array<Column<CollectionRow, CollectionSortKey>> = [
  {
    id: 'title',
    header: 'Collection',
    sortKey: 'title',
    cell: (collection) => (
      <Link
        to="/collections/$collectionId"
        params={{ collectionId: collection.id }}
        className="font-medium hover:underline"
      >
        {collection.title}
      </Link>
    ),
  },
  {
    id: 'kind',
    header: 'Products are',
    className: 'text-gray-600 dark:text-gray-400',
    cell: (collection) =>
      collection.conditionCount > 0 ? 'Added by conditions' : 'Chosen by hand',
  },
  {
    id: 'productCount',
    header: 'Products',
    sortKey: 'productCount',
    sortFirst: 'desc',
    align: 'right',
    cell: (collection) => formatCount(collection.productCount),
  },
]

function CollectionsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Collections"
      noun={{ one: 'collection', other: 'collections' }}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
