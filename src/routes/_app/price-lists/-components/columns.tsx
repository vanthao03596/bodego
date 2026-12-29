import { RowLink } from '../../../../components/links'
import { describeAdjustment, describeAudience } from '../../../../features/price-lists/model'
import { formatCount } from '../../../../lib/format'
import type { PriceListRow, PriceListSortKey } from '../../../../features/price-lists/model'
import type { ListColumn } from '../../../../components/list'
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<PriceListRow, PriceListSortKey>> = [
  {
    id: 'name',
    header: t('Tên'),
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
    header: t('Áp dụng cho'),
    value: ({ audiences }) => audiences.map(describeAudience).join(', '),
    cell: ({ audiences }) =>
      audiences.length === 0 ? (
        <span className="text-muted-foreground">{t('Chưa có ai')}</span>
      ) : (
        audiences.map(describeAudience).join(', ')
      ),
  },
  {
    id: 'adjustmentBps',
    header: t('Mức giá'),
    sortKey: 'adjustmentBps',
    value: ({ adjustmentBps }) => describeAdjustment(adjustmentBps),
    cell: ({ adjustmentBps }) => describeAdjustment(adjustmentBps),
  },
  {
    id: 'priceCount',
    header: t('Giá riêng'),
    align: 'right',
    value: ({ priceCount }) => priceCount,
    cell: ({ priceCount }) => formatCount(priceCount),
  },
]
