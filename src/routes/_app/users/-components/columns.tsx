import { RowLink } from '../../../../components/links'
import { Avatar } from '../../../../components/ui'
import { RoleBadge, UserStatusBadge } from '../../../../features/users/badges'
import { formatDate } from '../../../../lib/format'
import { userStatusLabels } from '../../../../features/users/model'
import type { User, UserSortKey } from '../../../../features/users/model'
import type { ListColumn } from '../../../../components/list'
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<User, UserSortKey>> = [
  {
    id: 'name',
    header: t('Tên'),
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
    header: t('Vai trò // one'),
    value: ({ role }) => role,
    cell: (user) => <RoleBadge role={user.role} admin={user.admin} />,
  },
  {
    id: 'status',
    phone: 'plain',
    header: t('Trạng thái'),
    value: ({ status }) => userStatusLabels[status],
    cell: (user) => <UserStatusBadge status={user.status} />,
  },
  {
    id: 'createdAt',
    header: t('Ngày tạo'),
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ createdAt }) => new Date(createdAt),
    cell: (user) => formatDate(user.createdAt),
  },
]
