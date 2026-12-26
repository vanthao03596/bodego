import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { Key } from 'react'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { productsResource } from '../../../features/products/api'
import { useCanEdit } from '../../../lib/auth/auth'
import { loadQuery } from '../../../lib/route-loading'
import { BulkBar } from './-components/bulk'
import { columns } from './-components/columns'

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
  const { sort, dir } = Route.useSearch()
  const canEdit = useCanEdit()
  const [selected, setSelected] = useState<ReadonlySet<Key>>(new Set())
  return (
    <div className="space-y-4">
      <ListResults
        list="products"
        data={data}
        caption="Sản phẩm"
        noun="sản phẩm"
        columns={columns}
        rowKey={(product) => product.id}
        sort={{ sort, dir }}
        selection={
          canEdit
            ? { keys: selected, onChange: setSelected, label: (product) => product.title }
            : undefined
        }
      />
      {/* Only products that are on screen count, not those of another page or filter. */}
      <BulkBar
        ids={data.items.map(({ id }) => id).filter((id) => selected.has(id))}
        onClear={() => setSelected(new Set())}
      />
    </div>
  )
}
