import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { RowLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import { ListSkeleton } from '../../../components/ui'
import { draftsResource } from '../../../features/orders/api'
import type { DraftSortKey, SavedDraftRow } from '../../../features/orders/model'
import { formatCount, formatDateTime } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/drafts/')({
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ listQueryOptions: draftsResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.listQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: DraftsResults,
})

const columns: Array<Column<SavedDraftRow, DraftSortKey>> = [
  {
    id: 'customer',
    header: 'Khách hàng',
    sortKey: 'customer',
    cell: ({ id, customer, contact }) => (
      <>
        <RowLink to="/orders/new" search={{ draft: id }}>
          {customer || 'Chưa có tên'}
        </RowLink>
        {contact && contact !== customer && (
          <span className="block text-gray-600 dark:text-gray-400">{contact}</span>
        )}
      </>
    ),
  },
  { id: 'channel', header: 'Kênh', cell: ({ channel }) => channel },
  {
    id: 'updatedAt',
    phone: 'plain',
    header: 'Sửa lần cuối',
    sortKey: 'updatedAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: ({ updatedAt }) => formatDateTime(updatedAt),
  },
  { id: 'items', header: 'Số lượng', align: 'right', cell: (row) => formatCount(row.itemCount) },
  {
    id: 'subtotal',
    phone: 'aside',
    header: 'Tạm tính',
    sortKey: 'subtotal',
    sortFirst: 'desc',
    align: 'right',
    cell: ({ subtotal }) => formatMoney(subtotal),
  },
]

function DraftsResults() {
  const { listQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(listQueryOptions)
  const { sort, dir, kind } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Đơn nháp và giỏ hàng"
      noun={kind === 'draft' ? 'đơn nháp' : 'giỏ hàng bỏ dở'}
      columns={columns}
      rowKey={(row) => row.id}
      sort={{ sort, dir }}
    />
  )
}
