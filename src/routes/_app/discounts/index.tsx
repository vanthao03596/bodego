import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { RowLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import { Badge, ListSkeleton } from '../../../components/ui'
import { discountsResource } from '../../../features/discounts/api'
import {
  describeDiscount,
  discountMethodLabels,
  discountStatusLabels,
  discountStatusTones,
} from '../../../features/discounts/model'
import type { DiscountRow, DiscountSortKey } from '../../../features/discounts/model'
import { formatCount, formatDate } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/discounts/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: discountsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: DiscountsResults,
})

const columns: Array<Column<DiscountRow, DiscountSortKey>> = [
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
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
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

function DiscountsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Khuyến mãi"
      noun="khuyến mãi"
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
