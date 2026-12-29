import { RowLink } from '../../../../components/links'
import { describeAdjustment, describeAudience } from '../../../../features/price-lists/model'
import { formatCount } from '../../../../lib/format'
import type { PriceListRow, PriceListSortKey } from '../../../../features/price-lists/model'
import type { ListColumn } from '../../../../components/list'
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<PriceListRow, PriceListSortKey>> = [
  {
    id: 'name',
    header: m.name(),
    sortKey: 'name',
    value: ({ name }) => name,
    cell: (list) => (
      <RowLink to="/price-lists/$priceListId" params={{ priceListId: list.id }}>
        {list.name}
      </RowLink>
    ),
  },
  {
    id: 'audiences',
    header: m.applies_to(),
    value: ({ audiences }) => audiences.map(describeAudience).join(', '),
    cell: ({ audiences }) =>
      audiences.length === 0 ? (
        <span className="text-muted-foreground">{m.price_lists_nobody_yet()}</span>
      ) : (
        audiences.map(describeAudience).join(', ')
      ),
  },
  {
    id: 'adjustmentBps',
    header: m.price_lists_prices(),
    sortKey: 'adjustmentBps',
    value: ({ adjustmentBps }) => describeAdjustment(adjustmentBps),
    cell: ({ adjustmentBps }) => describeAdjustment(adjustmentBps),
  },
  {
    id: 'priceCount',
    header: m.own_prices(),
    align: 'right',
    value: ({ priceCount }) => priceCount,
    cell: ({ priceCount }) => formatCount(priceCount),
  },
]
