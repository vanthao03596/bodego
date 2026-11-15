import { Badge } from '../../components/ui'
import type { BadgeTone } from '../../components/ui'
import { userRoleLabels, userStatusLabels } from './model'
import type { UserRole, UserStatus } from './model'

const roleTones: Record<UserRole, BadgeTone> = {
  admin: 'violet',
  editor: 'blue',
  viewer: 'gray',
}

export function RoleBadge({ role }: { role: UserRole }) {
  return <Badge tone={roleTones[role]}>{userRoleLabels[role]}</Badge>
}

const statusTones: Record<UserStatus, BadgeTone> = {
  active: 'green',
  invited: 'amber',
  disabled: 'red',
}

export function UserStatusBadge({ status }: { status: UserStatus }) {
  return <Badge tone={statusTones[status]}>{userStatusLabels[status]}</Badge>
}
