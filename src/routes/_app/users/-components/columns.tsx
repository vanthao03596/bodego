import { RowLink } from '../../../../components/links'
import { Avatar } from '../../../../components/ui'
import { RoleBadge, UserStatusBadge } from '../../../../features/users/badges'
import { formatDate } from '../../../../lib/format'
import { userRoleLabels, userStatusLabels } from '../../../../features/users/model'
import type { User, UserSortKey } from '../../../../features/users/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<User, UserSortKey>> = [
  {
    id: 'name',
    header: 'Tên',
    sortKey: 'name',
    value: ({ name }) => name,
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
    className: 'text-muted-foreground',
    value: ({ email }) => email,
    cell: (user) => user.email,
  },
  {
    id: 'role',
    phone: 'plain',
    header: 'Vai trò',
    value: ({ role }) => userRoleLabels[role],
    cell: (user) => <RoleBadge role={user.role} />,
  },
  {
    id: 'status',
    phone: 'plain',
    header: 'Trạng thái',
    value: ({ status }) => userStatusLabels[status],
    cell: (user) => <UserStatusBadge status={user.status} />,
  },
  {
    id: 'createdAt',
    header: 'Ngày tạo',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ createdAt }) => new Date(createdAt),
    cell: (user) => formatDate(user.createdAt),
  },
]
