import { RowLink } from '../../../../components/links'
import { Avatar } from '../../../../components/ui'
import { RoleBadge, UserStatusBadge } from '../../../../features/users/badges'
import { formatDate } from '../../../../lib/format'
import type { User, UserSortKey } from '../../../../features/users/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<User, UserSortKey>> = [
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
    className: 'text-muted-foreground',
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
    className: 'whitespace-nowrap text-muted-foreground',
    cell: (user) => formatDate(user.createdAt),
  },
]
