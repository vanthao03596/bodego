import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { RowLink } from '../../../components/links'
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
    header: 'Phiếu chuyển',
    cell: ({ id, reference }) => (
      <>
        <RowLink to="/transfers/$transferId" params={{ transferId: id }}>
          #{id}
        </RowLink>
        {reference && <span className="block text-gray-600 dark:text-gray-400">{reference}</span>}
      </>
    ),
  },
  { id: 'from', header: 'Từ', cell: ({ from }) => from ?? supplierLabel },
  { id: 'to', header: 'Đến', cell: ({ to }) => to },
  {
    id: 'status',
    phone: 'aside',
    header: 'Trạng thái',
    cell: ({ status }) => (
      <Badge tone={transferStatusTones[status]}>{transferStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: 'Đã nhận',
    align: 'right',
    cell: ({ received, quantity }) => `${formatCount(received)}/${formatCount(quantity)}`,
  },
  {
    id: 'expectedOn',
    header: 'Dự kiến',
    sortKey: 'expectedOn',
    className: 'whitespace-nowrap',
    cell: ({ expectedOn }) => expectedOn && formatDayLong(expectedOn),
  },
  {
    id: 'createdAt',
    header: 'Ngày gửi',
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
      caption="Chuyển kho"
      noun="phiếu chuyển"
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
