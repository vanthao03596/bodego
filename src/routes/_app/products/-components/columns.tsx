import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import { productStatusLabels, productStatusTones } from '../../../../features/products/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { formatCount } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import type { ProductRow, ProductSortKey } from '../../../../features/products/model'
import type { ListColumn } from '../../../../components/list'
import { t } from '../../../../lib/text'

function priceRange({ minPrice, maxPrice }: ProductRow) {
  if (minPrice === null || maxPrice === null) return ''
  if (minPrice === maxPrice) return formatMoney(minPrice)
  return t('{from} đến {to}', {
    from: formatMoney(minPrice),
    to: formatMoney(maxPrice),
  })
}

export const columns: Array<ListColumn<ProductRow, ProductSortKey>> = [
  {
    id: 'title',
    header: t('Sản phẩm // one'),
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
    header: t('Trạng thái'),
    value: ({ status }) => productStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={productStatusTones[status]}>{productStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'category',
    phone: 'plain',
    header: t('Danh mục // one'),
    className: 'text-muted-foreground',
    value: ({ category }) => category,
    cell: ({ category }) => category,
  },
  {
    id: 'variants',
    header: t('Biến thể'),
    align: 'right',
    value: ({ variantCount }) => variantCount,
    cell: (product) => formatCount(product.variantCount),
  },
  {
    id: 'available',
    header: t('Có thể bán'),
    sortKey: 'available',
    align: 'right',
    value: ({ available }) => available ?? t('Không theo dõi'),
    cell: ({ available }) =>
      available === null ? (
        <span className="text-muted-foreground">{t('Không theo dõi')}</span>
      ) : (
        <span className={available <= 0 ? 'text-danger' : undefined}>{formatCount(available)}</span>
      ),
  },
  {
    id: 'price',
    phone: 'aside',
    header: t('Giá'),
    sortKey: 'price',
    align: 'right',
    value: {
      [t('Giá thấp nhất')]: ({ minPrice }) => amountCell(minPrice),
      [t('Giá cao nhất')]: ({ maxPrice }) => amountCell(maxPrice),
    },
    cell: priceRange,
  },
]
