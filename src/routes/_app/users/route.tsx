import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ChoiceField } from '../../../components/form-fields'
import { PlusIcon } from '../../../components/icons'
import { ButtonLink, FilterChipLink } from '../../../components/links'
import { SearchInput } from '../../../components/search-input'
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
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const filtered = search.q !== '' || search.role !== undefined || search.status.length > 0

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <SearchInput
        label="Tìm kiếm"
        placeholder="Tên hoặc email"
        value={search.q}
        className="w-full sm:w-64"
        // Typing replaces the history entry instead of adding one per keystroke.
        onSearch={(q) =>
          navigate({
            search: (prev) => ({ ...prev, q, page: 1 }),
            replace: true,
            resetScroll: false,
          })
        }
      />
      <ChoiceField
        label="Vai trò"
        options={userRoles}
        labels={userRoleLabels}
        value={search.role}
        emptyLabel="Tất cả vai trò"
        onValueChange={(role) =>
          navigate({ search: (prev) => ({ ...prev, role, page: 1 }), resetScroll: false })
        }
      />
      <div className="flex flex-col gap-1">
        <span className="text-[0.8125rem] font-medium">Trạng thái</span>
        <div
          role="group"
          aria-label="Trạng thái"
          className="flex flex-wrap items-center gap-1.5 py-1"
        >
          {userStatuses.map((status) => {
            const selected = search.status.includes(status)
            return (
              <FilterChipLink
                key={status}
                from={Route.fullPath}
                search={(prev) => ({
                  ...prev,
                  status: selected
                    ? prev.status.filter((value) => value !== status)
                    : [...prev.status, status],
                  page: 1,
                })}
                selected={selected}
                resetScroll={false}
              >
                {userStatusLabels[status]}
              </FilterChipLink>
            )
          })}
        </div>
      </div>
      {filtered && (
        <ButtonLink
          from={Route.fullPath}
          // Clears the filters but keeps how the list is sorted and paged.
          search={({ sort, dir, pageSize }) => ({ sort, dir, pageSize })}
          variant="ghost"
          resetScroll={false}
        >
          Xóa bộ lọc
        </ButtonLink>
      )}
    </div>
  )
}
