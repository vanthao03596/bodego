import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { AddLink } from '../../../components/links'
import { FilterChips, ListToolbar, RecordFilter } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { userSortKeys, userStatusLabels, userStatuses } from '../../../features/users/model'
import { createListSearch } from '../../../lib/crud/list-search'
import { allRolesQuery } from '../../../features/roles/api'
import { usersResource } from '../../../features/users/api'
import { deferQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

const usersSearch = createListSearch({
  sortKeys: userSortKeys,
  defaultSort: 'name',
  filters: {
    roleId: z.number().int().positive().optional().catch(undefined),
    status: z.array(z.enum(userStatuses)).default([]).catch([]),
  },
})

export const Route = createFileRoute('/_app/users')({
  validateSearch: usersSearch.schema,
  search: { middlewares: [stripSearchParams({ ...usersSearch.defaults, status: [] })] },
  loader: ({ context }) => deferQuery(context.queryClient, allRolesQuery),
  head: () => ({ meta: [{ title: pageTitle(t('Nhân viên')) }] }),
  component: UsersLayout,
})

function UsersLayout() {
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Nhân viên')}
        description={t(
          'Những người đăng nhập được vào đây. Mỗi người có một vai trò, và vai trò quyết định họ làm được gì.',
        )}
        actions={<AddLink to="/users/new">{t('Thêm nhân viên')}</AddLink>}
      />
      <Toolbar />
      <Outlet />
    </div>
  )
}

function Toolbar() {
  const { roleId, status } = Route.useSearch()
  const { data: roles } = useQuery(allRolesQuery)
  return (
    <ListToolbar
      list="users"
      columns={columns}
      file={{ name: t('nhan-vien'), rows: usersResource.api.export }}
      placeholder={t('Tên hoặc email')}
      filters={[roleId, status]}
    >
      <RecordFilter
        label={t('Vai trò // one')}
        emptyLabel={t('Tất cả vai trò')}
        param="roleId"
        options={roles?.items ?? []}
        value={roleId}
      />
      <FilterChips
        label={t('Trạng thái')}
        param="status"
        options={userStatuses}
        labels={userStatusLabels}
        value={status}
      />
    </ListToolbar>
  )
}
