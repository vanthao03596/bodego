import { RowLink } from '../../../../components/links'
import { variantName } from '../../../../features/products/model'
import { formatCount } from '../../../../lib/format'
import type { InventorySortKey, StockRow } from '../../../../features/inventory/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<StockRow, InventorySortKey>> = [
  {
    id: 'product',
    header: 'Sản phẩm',
    sortKey: 'product',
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
    cell: (item) => item.sku,
  },
  {
    id: 'available',
    header: 'Có thể bán',
    sortKey: 'available',
    align: 'right',
    cell: (item) => (
      <span className={item.available <= 0 ? 'text-danger' : undefined}>
        {formatCount(item.available)}
      </span>
    ),
  },
  {
    id: 'committed',
    header: 'Chờ giao',
    align: 'right',
    cell: (item) => formatCount(item.committed),
  },
  {
    id: 'onHand',
    header: 'Tồn thực tế',
    sortKey: 'onHand',
    sortFirst: 'desc',
    align: 'right',
    cell: (item) => formatCount(item.onHand),
  },
  {
    id: 'incoming',
    header: 'Sắp về',
    align: 'right',
    cell: (item) => formatCount(item.incoming),
  },
]
