import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { RecordField } from '../../../components/form-fields'
import { DateRangeFilter, ListToolbar, SelectFilter } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  activityActionLabels,
  activityActions,
  activitySubjectLabels,
  activitySubjects,
} from '../../../features/activity/model'
import { usersResource } from '../../../features/users/api'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

const search = createListSearch({
  sortKeys: ['createdAt'],
  defaultSort: 'createdAt',
  defaultDir: 'desc',
  filters: {
    actorId: z.number().int().positive().optional().catch(undefined),
    action: z.enum(activityActions).optional().catch(undefined),
    subject: z.enum(activitySubjects).optional().catch(undefined),
    from: z.iso.date().optional().catch(undefined),
    to: z.iso.date().optional().catch(undefined),
  },
})

const staffQuery = usersResource.queries.list({ pageSize: 100, sort: 'name' })

export const Route = createFileRoute('/_app/activity')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  loader: ({ context }) => deferQuery(context.queryClient, staffQuery),
  head: () => ({ meta: [{ title: pageTitle(t('Nhật ký')) }] }),
  component: ActivityLayout,
})

function ActivityLayout() {
  const { actorId, action, subject, from, to } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: staff } = useQuery(staffQuery)
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Nhật ký')}
        description={t(
          'Ai đã thêm, sửa, xóa hay xuất file. Lịch sử của đơn hàng và tồn kho nằm ở trang của từng đơn, từng sản phẩm trong kho.',
        )}
      />
      <ListToolbar
        list="activity"
        columns={columns}
        placeholder={t('Tên sản phẩm, khách, vai trò...')}
        filters={[actorId, action, subject, from ?? to]}
      >
        <RecordField
          label={t('Nhân viên // one')}
          emptyLabel={t('Mọi nhân viên')}
          options={staff?.items ?? []}
          value={actorId}
          onValueChange={(id) =>
            navigate({
              search: (prev) => ({ ...prev, actorId: id ?? undefined, page: 1 }),
              resetScroll: false,
            })
          }
        />
        <SelectFilter
          label={t('Việc')}
          emptyLabel={t('Mọi việc')}
          param="action"
          options={activityActions}
          labels={activityActionLabels}
          value={action}
        />
        <SelectFilter
          label={t('Ở đâu')}
          emptyLabel={t('Mọi mục')}
          param="subject"
          options={activitySubjects}
          labels={activitySubjectLabels}
          value={subject}
        />
        <DateRangeFilter
          label={t('Ngày')}
          params={{ from: 'from', to: 'to' }}
          from={from}
          to={to}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
