import { RowLink } from '../../../../components/links'
import { variantName } from '../../../../features/products/model'
import { formatCount } from '../../../../lib/format'
import { DaysLeft } from '../../../../features/inventory/days-left'
import { daysLeft } from '../../../../features/inventory/model'
import type { InventorySortKey, StockRow } from '../../../../features/inventory/model'
import type { ListColumn } from '../../../../components/list'
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<StockRow, InventorySortKey>> = [
  {
    id: 'product',
    header: m.product(),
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
    // Whole on one line, unless it would push the numbers out of view.
    cell: (item) => <span className="block w-max max-w-40 break-words">{item.sku}</span>,
  },
  {
    id: 'available',
    header: m.available(),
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
    header: m.lasts(),
    align: 'right',
    className: 'whitespace-nowrap',
    value: daysLeft,
    cell: (item) => <DaysLeft days={daysLeft(item)} />,
  },
  {
    id: 'committed',
    header: m.to_ship(),
    align: 'right',
    value: ({ committed }) => committed,
    cell: (item) => formatCount(item.committed),
  },
  {
    id: 'onHand',
    header: m.in_stock(),
    sortKey: 'onHand',
    sortFirst: 'desc',
    align: 'right',
    value: ({ onHand }) => onHand,
    cell: (item) => formatCount(item.onHand),
  },
  {
    id: 'incoming',
    header: m.incoming(),
    align: 'right',
    value: ({ incoming }) => incoming,
    cell: (item) => formatCount(item.incoming),
  },
]
