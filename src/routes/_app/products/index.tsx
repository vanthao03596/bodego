import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { ListResults } from '../../../components/list'
import { Badge, ListSkeleton } from '../../../components/ui'
import { productsResource } from '../../../features/products/api'
import { imageUrl, productStatusLabels, productStatusTones } from '../../../features/products/model'
import type { ProductRow, ProductSortKey } from '../../../features/products/model'
import { formatCount } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'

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
  return `${formatMoney(minPrice)} to ${formatMoney(maxPrice)}`
}

const columns: Array<Column<ProductRow, ProductSortKey>> = [
  {
    id: 'title',
    header: 'Product',
    sortKey: 'title',
    cell: (product) => (
      <span className="flex items-center gap-3">
        {product.imageId ? (
          <img
            src={imageUrl(product.imageId)}
            alt=""
            loading="lazy"
            className="size-10 shrink-0 rounded border border-gray-200 object-cover dark:border-gray-800"
          />
        ) : (
          <span className="size-10 shrink-0 rounded bg-gray-100 dark:bg-gray-800" />
        )}
        <Link
          to="/products/$productId"
          params={{ productId: product.id }}
          className="font-medium hover:underline"
        >
          {product.title}
        </Link>
      </span>
    ),
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ status }) => (
      <Badge tone={productStatusTones[status]}>{productStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'category',
    header: 'Category',
    className: 'text-gray-600 dark:text-gray-400',
    cell: ({ category }) => category,
  },
  {
    id: 'variants',
    header: 'Variants',
    align: 'right',
    cell: (product) => formatCount(product.variantCount),
  },
  {
    id: 'available',
    header: 'Available',
    sortKey: 'available',
    align: 'right',
    cell: ({ available }) =>
      available === null ? (
        <span className="text-gray-500 dark:text-gray-400">Not tracked</span>
      ) : (
        <span className={available <= 0 ? 'text-red-700 dark:text-red-400' : undefined}>
          {formatCount(available)}
        </span>
      ),
  },
  { id: 'price', header: 'Price', sortKey: 'price', align: 'right', cell: priceRange },
]

function ProductsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Products"
      noun={{ one: 'product', other: 'products' }}
      columns={columns}
      rowKey={(product) => product.id}
      sort={{ sort, dir }}
    />
  )
}
