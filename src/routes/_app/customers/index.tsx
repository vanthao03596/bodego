import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { ListResults } from '../../../components/list'
import { Badge, ListSkeleton } from '../../../components/ui'
import { customersResource } from '../../../features/customers/api'
import { customerStateLabels, customerStateTones } from '../../../features/customers/model'
import type { CustomerRow, CustomerSortKey } from '../../../features/customers/model'
import { formatCount, formatDate } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/customers/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: customersResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: CustomersResults,
})

const columns: Array<Column<CustomerRow, CustomerSortKey>> = [
  {
    id: 'name',
    header: 'Name',
    sortKey: 'name',
    cell: (customer) => (
      <Link
        to="/customers/$customerId"
        params={{ customerId: customer.id }}
        className="font-medium hover:underline"
      >
        {customer.name}
      </Link>
    ),
  },
  {
    id: 'contact',
    header: 'Contact',
    className: 'text-gray-600 dark:text-gray-400',
    cell: ({ email, phone }) => [email, phone].filter(Boolean).join(', '),
  },
  {
    id: 'state',
    header: 'Account',
    cell: ({ state }) => (
      <Badge tone={customerStateTones[state]}>{customerStateLabels[state]}</Badge>
    ),
  },
  {
    id: 'orderCount',
    header: 'Orders',
    sortKey: 'orderCount',
    sortFirst: 'desc',
    align: 'right',
    cell: (customer) => formatCount(customer.orderCount),
  },
  {
    id: 'spent',
    header: 'Paid',
    sortKey: 'spent',
    sortFirst: 'desc',
    align: 'right',
    cell: (customer) => formatMoney(customer.spent),
  },
  {
    id: 'createdAt',
    header: 'Since',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: (customer) => formatDate(customer.createdAt),
  },
]

function CustomersResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Customers"
      noun={{ one: 'customer', other: 'customers' }}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
