import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import type { Column } from '../../../components/data-table'
import { ListResults } from '../../../components/list'
import { RowLink } from '../../../components/links'
import { Avatar, ListSkeleton } from '../../../components/ui'
import { usersResource } from '../../../features/users/api'
import { RoleBadge, UserStatusBadge } from '../../../features/users/badges'
import type { User, UserSortKey } from '../../../features/users/model'
import { formatDate } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'

export const Route = createFileRoute('/_app/users/')({
  // Every search param here changes the data. A param that only changes
  // presentation (a table/cards toggle, say) belongs out of the deps, so
  // switching it doesn't refetch.
  loaderDeps: ({ search }) => search,
  context: ({ deps }) => ({ usersQueryOptions: usersResource.queries.list(deps) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.usersQueryOptions)
  },
  pendingComponent: () => <ListSkeleton />,
  component: UsersResults,
})

const columns: Array<Column<User, UserSortKey>> = [
  {
    id: 'name',
    header: 'Tên',
    sortKey: 'name',
    cell: (user) => (
      <div className="flex items-center gap-3">
        <Avatar name={user.name} />
        <RowLink to="/users/$userId" params={{ userId: user.id }}>
          {user.name}
        </RowLink>
      </div>
    ),
  },
  {
    id: 'email',
    phone: 'plain',
    header: 'Email',
    sortKey: 'email',
    className: 'text-gray-600 dark:text-gray-400',
    cell: (user) => user.email,
  },
  { id: 'role', phone: 'plain', header: 'Vai trò', cell: (user) => <RoleBadge role={user.role} /> },
  {
    id: 'status',
    phone: 'plain',
    header: 'Trạng thái',
    cell: (user) => <UserStatusBadge status={user.status} />,
  },
  {
    id: 'createdAt',
    header: 'Ngày tạo',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: (user) => formatDate(user.createdAt),
  },
]

function UsersResults() {
  const { usersQueryOptions } = Route.useRouteContext()
  const { data } = useSuspenseQuery(usersQueryOptions)
  const { sort, dir } = Route.useSearch()
  return (
    <ListResults
      data={data}
      caption="Nhân viên"
      noun="nhân viên"
      columns={columns}
      rowKey={(user) => user.id}
      sort={{ sort, dir }}
    />
  )
}
