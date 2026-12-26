import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar, SelectFilter } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  userRoleLabels,
  userRoles,
  userSortKeys,
  userStatusLabels,
  userStatuses,
} from '../../../features/users/model'
import { createListSearch } from '../../../lib/crud/list-search'
import { usersResource } from '../../../features/users/api'
import { columns } from './-components/columns'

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
    role: z.enum(userRoles).optional().catch(undefined),
    status: z.array(z.enum(userStatuses)).default([]).catch([]),
  },
})

export const Route = createFileRoute('/_app/users')({
  validateSearch: usersSearch.schema,
  // Default values stay out of the URL: `/users` and `/users?page=1` are the same link.
  search: { middlewares: [stripSearchParams({ ...usersSearch.defaults, status: [] })] },
  head: () => ({ meta: [{ title: pageTitle('Nhân viên') }] }),
  component: UsersLayout,
})

function UsersLayout() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Nhân viên"
        description="Những người đăng nhập được vào đây. Người xem chỉ xem, biên tập viên quản lý cửa hàng, quản trị viên quản lý cả nhân viên."
        actions={
          <ButtonLink to="/users/new" variant="primary">
            <PlusIcon />
            Thêm nhân viên
          </ButtonLink>
        }
      />
      <Toolbar />
      <Outlet />
    </div>
  )
}

function Toolbar() {
  const { role, status } = Route.useSearch()
  return (
    <ListToolbar
      list="users"
      columns={columns}
      file={{ name: 'nhan-vien', rows: usersResource.api.list }}
      placeholder="Tên hoặc email"
      filters={[role, status]}
    >
      <SelectFilter
        label="Vai trò"
        emptyLabel="Tất cả vai trò"
        param="role"
        options={userRoles}
        labels={userRoleLabels}
        value={role}
      />
      <FilterChips
        label="Trạng thái"
        param="status"
        options={userStatuses}
        labels={userStatusLabels}
        value={status}
      />
    </ListToolbar>
  )
}
