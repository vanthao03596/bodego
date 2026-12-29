import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import { productStatusLabels, productStatusTones } from '../../../../features/products/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { formatCount } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import type { ProductRow, ProductSortKey } from '../../../../features/products/model'
import type { ListColumn } from '../../../../components/list'
import { m } from '../../../../lib/text'

function priceRange({ minPrice, maxPrice }: ProductRow) {
  if (minPrice === null || maxPrice === null) return ''
  if (minPrice === maxPrice) return formatMoney(minPrice)
  return m.from_to({ from: formatMoney(minPrice), to: formatMoney(maxPrice) })
}

export const columns: Array<ListColumn<ProductRow, ProductSortKey>> = [
  {
    id: 'title',
    header: m.product(),
    sortKey: 'title',
    value: ({ title }) => title,
    cell: (product) => (
      <span className="flex items-center gap-3">
        <Thumbnail imageId={product.imageId} compact />
        <RowLink to="/products/$productId" params={{ productId: product.id }}>
          {product.title}
        </RowLink>
      </span>
    ),
  },
  {
    id: 'status',
    phone: 'plain',
    header: m.status(),
    value: ({ status }) => productStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={productStatusTones[status]}>{productStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'category',
    phone: 'plain',
    header: m.category(),
    className: 'text-muted-foreground',
    value: ({ category }) => category,
    cell: ({ category }) => category,
  },
  {
    id: 'variants',
    header: m.variants(),
    align: 'right',
    value: ({ variantCount }) => variantCount,
    cell: (product) => formatCount(product.variantCount),
  },
  {
    id: 'available',
    header: m.available(),
    sortKey: 'available',
    align: 'right',
    value: ({ available }) => available ?? m.products_not_tracked(),
    cell: ({ available }) =>
      available === null ? (
        <span className="text-muted-foreground">{m.products_not_tracked()}</span>
      ) : (
        <span className={available <= 0 ? 'text-danger' : undefined}>{formatCount(available)}</span>
      ),
  },
  {
    id: 'price',
    phone: 'aside',
    header: m.price(),
    sortKey: 'price',
    align: 'right',
    value: {
      [m.products_lowest_price()]: ({ minPrice }) => amountCell(minPrice),
      [m.products_highest_price()]: ({ maxPrice }) => amountCell(maxPrice),
    },
    cell: priceRange,
  },
]
