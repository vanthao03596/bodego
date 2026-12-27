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
const capital = (text: string) => text[0].toUpperCase() + text.slice(1)
const subjectLabels = Object.fromEntries(
  Object.entries(activitySubjectLabels).map(([subject, label]) => [subject, capital(label)]),
) as typeof activitySubjectLabels
const actionLabels = { ...activityActionLabels, publish: 'Đăng bán tất cả' }

export const Route = createFileRoute('/_app/activity')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  loader: ({ context }) => deferQuery(context.queryClient, staffQuery),
  head: () => ({ meta: [{ title: pageTitle('Nhật ký') }] }),
  component: ActivityLayout,
})

function ActivityLayout() {
  const { actorId, action, subject, from, to } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: staff } = useQuery(staffQuery)
  return (
    <div className="space-y-page">
      <PageHeader
        title="Nhật ký"
        description="Ai đã thêm, sửa, xóa hay xuất file. Lịch sử của đơn hàng và tồn kho nằm ở trang của từng đơn, từng sản phẩm trong kho."
      />
      <ListToolbar
        list="activity"
        columns={columns}
        placeholder="Tên sản phẩm, khách, vai trò..."
        filters={[actorId, action, subject, from ?? to]}
      >
        <RecordField
          label="Nhân viên"
          emptyLabel="Mọi nhân viên"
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
          label="Việc"
          emptyLabel="Mọi việc"
          param="action"
          options={activityActions}
          labels={actionLabels}
          value={action}
        />
        <SelectFilter
          label="Ở đâu"
          emptyLabel="Mọi mục"
          param="subject"
          options={activitySubjects}
          labels={subjectLabels}
          value={subject}
        />
        <DateRangeFilter label="Ngày" params={{ from: 'from', to: 'to' }} from={from} to={to} />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
