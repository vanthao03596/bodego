import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { productsResource } from '../../../features/products/api'
import { useCan } from '../../../lib/auth/auth'
import { loadQuery } from '../../../lib/route-loading'
import { useListSelection } from '../../../lib/use-list-selection'
import { BulkBar } from './-components/bulk'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/products/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: productsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: ProductsResults,
})

function ProductsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const search = Route.useSearch()
  const canEdit = useCan('products.edit')
  const selection = useListSelection({ data, search, list: productsResource.api.list })
  return (
    <div className="space-y-4">
      <ListResults
        list="products"
        data={data}
        caption={t('Sản phẩm')}
        noun={t('sản phẩm // noun')}
        columns={columns}
        rowKey={(product) => product.id}
        sort={search}
        selection={canEdit ? { ...selection, label: (product) => product.title } : undefined}
      />
      <BulkBar ids={selection.rows.map(({ id }) => id)} selection={selection} />
    </div>
  )
}
