import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { AreaLink } from '../../components/links'
import { SimpleList } from '../../components/simple-list'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allGroupsQuery, groupsResource } from '../../features/customers/api'
import { GroupDialog } from '../../features/customers/group-dialog'
import { formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'

export const Route = createFileRoute('/_app/customer-groups')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allGroupsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Nhóm khách hàng') }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: GroupsPage,
})

function GroupsPage() {
  const { data } = useSuspenseQuery(allGroupsQuery)
  return (
    <SimpleList
      needs={{ edit: 'settings.edit', remove: 'settings.edit' }}
      title="Nhóm khách hàng"
      description="Khuyến mãi có thể chỉ dành cho một nhóm."
      noun="nhóm"
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: 'Tên',
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'minOrders',
          header: 'Tự động vào nhóm',
          cell: ({ minOrders }) =>
            minOrders === null
              ? 'Không'
              : minOrders === 1
                ? 'Sau đơn đầu tiên'
                : `Sau ${formatCount(minOrders)} đơn`,
        },
        {
          id: 'memberCount',
          header: 'Thêm thủ công',
          align: 'right',
          cell: ({ id, memberCount }) =>
            memberCount > 0 ? (
              <AreaLink needs="customers.view" to="/customers" search={{ groupId: id }}>
                {formatCount(memberCount)}
              </AreaLink>
            ) : (
              0
            ),
        },
      ]}
      remove={groupsResource.mutations.remove}
      deleteDescription="Khách trong nhóm vẫn còn. Không xóa được nhóm đang gắn với khuyến mãi."
      form={(group, onClose) => <GroupDialog group={group} onClose={onClose} />}
    />
  )
}
