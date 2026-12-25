import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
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
    header: 'Name',
    sortKey: 'title',
    cell: (discount) => (
      <Link
        to="/discounts/$discountId"
        params={{ discountId: discount.id }}
        className="font-medium hover:underline"
      >
        {discount.title}
      </Link>
    ),
  },
  {
    id: 'status',
    header: 'Status',
    cell: ({ status }) => (
      <Badge tone={discountStatusTones[status]}>{discountStatusLabels[status]}</Badge>
    ),
  },
  { id: 'value', header: 'Discount', cell: describeDiscount },
  { id: 'method', header: 'Method', cell: ({ method }) => discountMethodLabels[method] },
  {
    id: 'startsAt',
    header: 'Dates',
    sortKey: 'startsAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: ({ startsAt, endsAt }) =>
      endsAt ? `${formatDate(startsAt)} to ${formatDate(endsAt)}` : `From ${formatDate(startsAt)}`,
  },
  {
    id: 'usedCount',
    header: 'Used',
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
      caption="Discounts"
      noun={{ one: 'discount', other: 'discounts' }}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
