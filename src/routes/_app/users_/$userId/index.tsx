import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { Card, CardHeader, DescriptionList } from '../../../../components/ui'
import { userStatusLabels } from '../../../../features/users/model'
import { formatDateTime, formatRelative } from '../../../../lib/format'
import { t } from '../../../../lib/text'

export const Route = createFileRoute('/_app/users_/$userId/')({
  component: UserOverview,
})

function UserOverview() {
  // Inherited from the parent route, which already loaded the user.
  const { userQueryOptions } = Route.useRouteContext()
  const { data: user } = useSuspenseQuery(userQueryOptions)

  return (
    <Card>
      <CardHeader title={t('Thông tin')} />
      <DescriptionList
        className="px-card pt-3 pb-card"
        items={[
          { label: t('Tên'), value: user.name },
          { label: 'Email', value: user.email },
          { label: t('Vai trò // one'), value: user.role },
          { label: t('Trạng thái'), value: userStatusLabels[user.status] },
          {
            label: t('Ngày tạo'),
            value: `${formatDateTime(user.createdAt)} (${formatRelative(user.createdAt)})`,
          },
          { label: t('Mã người dùng'), value: String(user.id) },
        ]}
      />
    </Card>
  )
}
