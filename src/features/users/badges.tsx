import { Badge } from '../../components/ui'
import type { BadgeTone } from '../../components/ui'
import { userStatusLabels } from './model'
import type { User, UserStatus } from './model'

export function RoleBadge({ role, admin }: Pick<User, 'role' | 'admin'>) {
  return <Badge tone={admin ? 'violet' : 'gray'}>{role}</Badge>
}

const statusTones: Record<UserStatus, BadgeTone> = {
  active: 'green',
  invited: 'amber',
  disabled: 'red',
}

export function UserStatusBadge({ status }: { status: UserStatus }) {
  return <Badge tone={statusTones[status]}>{userStatusLabels[status]}</Badge>
}
