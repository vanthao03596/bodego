import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { RecordField } from '../../../components/form-fields'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { userSortKeys, userStatusLabels, userStatuses } from '../../../features/users/model'
import { createListSearch } from '../../../lib/crud/list-search'
import { allRolesQuery } from '../../../features/roles/api'
import { usersResource } from '../../../features/users/api'
import { deferQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

/*
 * The list keeps all of its state in the URL, so any view can be bookmarked,
 * shared, or restored with Back.
 *
 * This layout owns the search schema and the toolbar; the results are the
 * child index route. When a filter changes only the child's loader re-runs and
 * only its pending boundary can appear, so the search box never unmounts (or
 * loses focus) mid-typing. Detail and create pages live in `users_/`, which
 * keeps the `/users/...` URLs without rendering inside this layout.
 */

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
  // Default values stay out of the URL: `/users` and `/users?page=1` are the same link.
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
        actions={
          <ButtonLink to="/users/new" variant="primary">
            <PlusIcon />
            {t('Thêm nhân viên')}
          </ButtonLink>
        }
      />
      <Toolbar />
      <Outlet />
    </div>
  )
}

function Toolbar() {
  const { roleId, status } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: roles } = useQuery(allRolesQuery)
  return (
    <ListToolbar
      list="users"
      columns={columns}
      file={{ name: t('nhan-vien'), rows: usersResource.api.export }}
      placeholder={t('Tên hoặc email')}
      filters={[roleId, status]}
    >
      <RecordField
        label={t('Vai trò // one')}
        emptyLabel={t('Tất cả vai trò')}
        options={roles?.items ?? []}
        value={roleId}
        onValueChange={(id) =>
          navigate({
            search: (prev) => ({ ...prev, roleId: id ?? undefined, page: 1 }),
            resetScroll: false,
          })
        }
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
