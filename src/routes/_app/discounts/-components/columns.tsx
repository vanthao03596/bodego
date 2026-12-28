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
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<DiscountRow, DiscountSortKey>> = [
  {
    id: 'title',
    header: t('Tên'),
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
    header: t('Trạng thái'),
    value: ({ status }) => discountStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={discountStatusTones[status]}>{discountStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'value',
    phone: 'plain',
    header: t('Mức giảm'),
    value: describeDiscount,
    cell: describeDiscount,
  },
  {
    id: 'method',
    phone: 'plain',
    header: t('Cách áp dụng'),
    value: ({ method }) => discountMethodLabels[method],
    cell: ({ method }) => discountMethodLabels[method],
  },
  {
    id: 'startsAt',
    phone: 'plain',
    header: t('Thời gian // of a discount'),
    sortKey: 'startsAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: {
      [t('Bắt đầu')]: ({ startsAt }) => new Date(startsAt),
      [t('Kết thúc')]: ({ endsAt }) => endsAt && new Date(endsAt),
    },
    cell: ({ startsAt, endsAt }) =>
      endsAt
        ? t('{from} đến {to}', {
            from: formatDate(startsAt),
            to: formatDate(endsAt),
          })
        : t('Từ {date}', { date: formatDate(startsAt) }),
  },
  {
    id: 'usedCount',
    header: t('Đã dùng'),
    sortKey: 'usedCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ usedCount }) => usedCount,
    cell: (discount) => formatCount(discount.usedCount),
  },
]
