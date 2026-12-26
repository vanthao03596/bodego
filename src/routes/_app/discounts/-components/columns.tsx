import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import {
  describeDiscount,
  discountMethodLabels,
  discountStatusLabels,
  discountStatusTones,
} from '../../../../features/discounts/model'
import { formatCount, formatDate } from '../../../../lib/format'
import type { DiscountRow, DiscountSortKey } from '../../../../features/discounts/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<DiscountRow, DiscountSortKey>> = [
  {
    id: 'title',
    header: 'Tên',
    sortKey: 'title',
    cell: (discount) => (
      <RowLink to="/discounts/$discountId" params={{ discountId: discount.id }}>
        {discount.title}
      </RowLink>
    ),
  },
  {
    id: 'status',
    phone: 'aside',
    header: 'Trạng thái',
    cell: ({ status }) => (
      <Badge tone={discountStatusTones[status]}>{discountStatusLabels[status]}</Badge>
    ),
  },
  { id: 'value', phone: 'plain', header: 'Mức giảm', cell: describeDiscount },
  {
    id: 'method',
    phone: 'plain',
    header: 'Cách áp dụng',
    cell: ({ method }) => discountMethodLabels[method],
  },
  {
    id: 'startsAt',
    phone: 'plain',
    header: 'Thời gian',
    sortKey: 'startsAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    cell: ({ startsAt, endsAt }) =>
      endsAt ? `${formatDate(startsAt)} đến ${formatDate(endsAt)}` : `Từ ${formatDate(startsAt)}`,
  },
  {
    id: 'usedCount',
    header: 'Đã dùng',
    sortKey: 'usedCount',
    sortFirst: 'desc',
    align: 'right',
    cell: (discount) => formatCount(discount.usedCount),
  },
]
