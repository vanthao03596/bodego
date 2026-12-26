import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { ListResults } from '../../../components/list'
import { Badge, ListSkeleton } from '../../../components/ui'
import { transfersResource } from '../../../features/transfers/api'
import {
  supplierLabel,
  transferStatusLabels,
  transferStatusTones,
} from '../../../features/transfers/model'
import type { TransferRow, TransferSortKey } from '../../../features/transfers/model'
import { formatCount, formatDate, formatDayLong } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/transfers/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: transfersResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: TransfersResults,
})

const columns: Array<Column<TransferRow, TransferSortKey>> = [
  {
    id: 'id',
    header: 'Transfer',
    cell: ({ id, reference }) => (
      <>
        <Link
          to="/transfers/$transferId"
          params={{ transferId: id }}
          className="font-medium hover:underline"
        >
          #{id}
        </Link>
        {reference && <span className="block text-gray-600 dark:text-gray-400">{reference}</span>}
      </>
    ),
  },
  { id: 'from', header: 'From', cell: ({ from }) => from ?? supplierLabel },
  { id: 'to', header: 'To', cell: ({ to }) => to },
  {
    id: 'status',
    header: 'Status',
    cell: ({ status }) => (
      <Badge tone={transferStatusTones[status]}>{transferStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: 'Received',
    align: 'right',
    cell: ({ received, quantity }) => `${formatCount(received)} of ${formatCount(quantity)}`,
  },
  {
    id: 'expectedOn',
    header: 'Expected',
    sortKey: 'expectedOn',
    className: 'whitespace-nowrap',
    cell: ({ expectedOn }) => expectedOn && formatDayLong(expectedOn),
  },
  {
    id: 'createdAt',
    header: 'Sent',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: ({ createdAt }) => formatDate(createdAt),
  },
]

function TransfersResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Transfers"
      noun={{ one: 'transfer', other: 'transfers' }}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
