import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { Card, CardHeader, DescriptionList } from '../../../../components/ui'
import { userRoleLabels, userStatusLabels } from '../../../../features/users/model'
import { formatDateTime, formatRelative } from '../../../../lib/format'

export const Route = createFileRoute('/_app/users_/$userId/')({
  component: UserOverview,
})

function UserOverview() {
  // Inherited from the parent route, which already loaded the user.
  const { userQueryOptions } = Route.useRouteContext()
  const { data: user } = useSuspenseQuery(userQueryOptions)

  return (
    <Card className="max-w-2xl">
      <CardHeader title="Thông tin" />
      <DescriptionList
        className="px-5 pt-3 pb-5"
        items={[
          { label: 'Tên', value: user.name },
          { label: 'Email', value: user.email },
          { label: 'Vai trò', value: userRoleLabels[user.role] },
          { label: 'Trạng thái', value: userStatusLabels[user.status] },
          {
            label: 'Ngày tạo',
            value: `${formatDateTime(user.createdAt)} (${formatRelative(user.createdAt)})`,
          },
          { label: 'Mã người dùng', value: String(user.id) },
        ]}
      />
    </Card>
  )
}
