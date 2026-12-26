import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { Key } from 'react'

import type { Column } from '../../../components/data-table'
import { RowLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import { Badge, ListSkeleton } from '../../../components/ui'
import { productsResource } from '../../../features/products/api'
import { productStatusLabels, productStatusTones } from '../../../features/products/model'
import { Thumbnail } from '../../../features/products/thumbnail'
import type { ProductRow, ProductSortKey } from '../../../features/products/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { formatCount } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'
import { BulkBar } from './-components/bulk'

export const Route = createFileRoute('/_app/products/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: productsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: ProductsResults,
})

function priceRange({ minPrice, maxPrice }: ProductRow) {
  if (minPrice === null || maxPrice === null) return ''
  if (minPrice === maxPrice) return formatMoney(minPrice)
  return `${formatMoney(minPrice)} đến ${formatMoney(maxPrice)}`
}

const columns: Array<Column<ProductRow, ProductSortKey>> = [
  {
    id: 'title',
    header: 'Sản phẩm',
    sortKey: 'title',
    cell: (product) => (
      <span className="flex items-center gap-3">
        <Thumbnail imageId={product.imageId} />
        <RowLink to="/products/$productId" params={{ productId: product.id }}>
          {product.title}
        </RowLink>
      </span>
    ),
  },
  {
    id: 'status',
    phone: 'plain',
    header: 'Trạng thái',
    cell: ({ status }) => (
      <Badge tone={productStatusTones[status]}>{productStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'category',
    phone: 'plain',
    header: 'Danh mục',
    className: 'text-gray-600 dark:text-gray-400',
    cell: ({ category }) => category,
  },
  {
    id: 'variants',
    header: 'Biến thể',
    align: 'right',
    cell: (product) => formatCount(product.variantCount),
  },
  {
    id: 'available',
    header: 'Có thể bán',
    sortKey: 'available',
    align: 'right',
    cell: ({ available }) =>
      available === null ? (
        <span className="text-gray-500 dark:text-gray-400">Không theo dõi</span>
      ) : (
        <span className={available <= 0 ? 'text-red-700 dark:text-red-400' : undefined}>
          {formatCount(available)}
        </span>
      ),
  },
  {
    id: 'price',
    phone: 'aside',
    header: 'Giá',
    sortKey: 'price',
    align: 'right',
    cell: priceRange,
  },
]

function ProductsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  const canEdit = useCanEdit()
  const [selected, setSelected] = useState<ReadonlySet<Key>>(new Set())
  return (
    <div className="space-y-4">
      <ListResults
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
