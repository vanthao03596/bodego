import { RowLink } from '../../../../components/links'
import { variantName } from '../../../../features/products/model'
import { formatCount } from '../../../../lib/format'
import { daysLeft } from '../../../../features/inventory/model'
import type { InventorySortKey, StockRow } from '../../../../features/inventory/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<StockRow, InventorySortKey>> = [
  {
    id: 'product',
    header: 'Sản phẩm',
    sortKey: 'product',
    value: (item) => variantName(item.productTitle, item.variantTitle),
    cell: (item) => (
      <RowLink to="/inventory/$itemId" params={{ itemId: item.id }}>
        {variantName(item.productTitle, item.variantTitle)}
      </RowLink>
    ),
  },
  {
    id: 'sku',
    header: 'SKU',
    sortKey: 'sku',
    className: 'text-muted-foreground',
    value: ({ sku }) => sku,
    cell: (item) => item.sku,
  },
  {
    id: 'available',
    header: 'Có thể bán',
    sortKey: 'available',
    align: 'right',
    value: ({ available }) => available,
    cell: (item) => (
      <span className={item.available <= 0 ? 'text-danger' : undefined}>
        {formatCount(item.available)}
      </span>
    ),
  },
  {
    id: 'daysLeft',
    header: 'Đủ bán',
    align: 'right',
    value: daysLeft,
    cell: (item) => {
      const days = daysLeft(item)
      return days === null ? '–' : `${formatCount(days)} ngày`
    },
  },
  {
    id: 'committed',
    header: 'Chờ giao',
    align: 'right',
    value: ({ committed }) => committed,
    cell: (item) => formatCount(item.committed),
  },
  {
    id: 'onHand',
    header: 'Tồn thực tế',
    sortKey: 'onHand',
    sortFirst: 'desc',
    align: 'right',
    value: ({ onHand }) => onHand,
    cell: (item) => formatCount(item.onHand),
  },
  {
    id: 'incoming',
    header: 'Sắp về',
    align: 'right',
    value: ({ incoming }) => incoming,
    cell: (item) => formatCount(item.incoming),
  },
]
