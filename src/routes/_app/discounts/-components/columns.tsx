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
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<DiscountRow, DiscountSortKey>> = [
  {
    id: 'title',
    header: m.name(),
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
    header: m.status(),
    value: ({ status }) => discountStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={discountStatusTones[status]}>{discountStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'value',
    phone: 'plain',
    header: m.amount_off(),
    value: describeDiscount,
    cell: describeDiscount,
  },
  {
    id: 'method',
    phone: 'plain',
    header: m.how_its_applied(),
    value: ({ method }) => discountMethodLabels[method],
    cell: ({ method }) => discountMethodLabels[method],
  },
  {
    id: 'startsAt',
    phone: 'plain',
    header: m.discounts_dates(),
    sortKey: 'startsAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: {
      [m.start()]: ({ startsAt }) => new Date(startsAt),
      [m.end()]: ({ endsAt }) => endsAt && new Date(endsAt),
    },
    cell: ({ startsAt, endsAt }) =>
      endsAt
        ? m.from_to({ from: formatDate(startsAt), to: formatDate(endsAt) })
        : m.discounts_from_date({ date: formatDate(startsAt) }),
  },
  {
    id: 'usedCount',
    header: m.discounts_used(),
    sortKey: 'usedCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ usedCount }) => usedCount,
    cell: (discount) => formatCount(discount.usedCount),
  },
]
