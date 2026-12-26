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
    value: ({ title }) => title,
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
    value: ({ status }) => discountStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={discountStatusTones[status]}>{discountStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'value',
    phone: 'plain',
    header: 'Mức giảm',
    value: describeDiscount,
    cell: describeDiscount,
  },
  {
    id: 'method',
    phone: 'plain',
    header: 'Cách áp dụng',
    value: ({ method }) => discountMethodLabels[method],
    cell: ({ method }) => discountMethodLabels[method],
  },
  {
    id: 'startsAt',
    phone: 'plain',
    header: 'Thời gian',
    sortKey: 'startsAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: {
      'Bắt đầu': ({ startsAt }) => new Date(startsAt),
      'Kết thúc': ({ endsAt }) => endsAt && new Date(endsAt),
    },
    cell: ({ startsAt, endsAt }) =>
      endsAt ? `${formatDate(startsAt)} đến ${formatDate(endsAt)}` : `Từ ${formatDate(startsAt)}`,
  },
  {
    id: 'usedCount',
    header: 'Đã dùng',
    sortKey: 'usedCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ usedCount }) => usedCount,
    cell: (discount) => formatCount(discount.usedCount),
  },
]
