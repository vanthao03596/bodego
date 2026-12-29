import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { Card, CardHeader } from '../../../../components/ui'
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

  const fields = [
    { label: t('Tên'), value: user.name },
    { label: 'Email', value: user.email },
    { label: t('Vai trò // one'), value: user.role },
    { label: t('Trạng thái'), value: userStatusLabels[user.status] },
    {
      label: t('Ngày tạo'),
      value: `${formatDateTime(user.createdAt)} (${formatRelative(user.createdAt)})`,
    },
    { label: t('Mã người dùng'), value: user.id },
  ]

  return (
    <Card>
      <CardHeader title={t('Thông tin')} />
      <dl className="grid gap-4 px-card pt-3 pb-card text-sm sm:grid-cols-2">
        {fields.map(({ label, value }) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
