import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { DataTable } from '../../components/data-table'
import { PlusIcon } from '../../components/icons'
import { ButtonLink, RowLink } from '../../components/links'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allRolesQuery } from '../../features/roles/api'
import { formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'

export const Route = createFileRoute('/_app/roles')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allRolesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Vai trò') }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: RolesPage,
})

function RolesPage() {
  const { data } = useSuspenseQuery(allRolesQuery)
  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title="Vai trò"
        description="Mỗi vai trò là một danh sách việc được làm. Mỗi nhân viên có một vai trò."
        actions={
          <ButtonLink to="/roles/new" variant="primary">
            <PlusIcon />
            Thêm vai trò
          </ButtonLink>
        }
      />
      <DataTable
        caption="Vai trò"
        rows={data.items}
        rowKey={(role) => role.id}
        columns={[
          {
            id: 'name',
            header: 'Tên',
            cell: (role) => (
              <RowLink to="/roles/$roleId" params={{ roleId: role.id }}>
                {role.name}
              </RowLink>
            ),
          },
          {
            id: 'description',
            phone: 'plain',
            header: 'Mô tả',
            className: 'text-muted-foreground',
            cell: (role) => role.description,
          },
          {
            id: 'permissions',
            header: 'Quyền',
            className: 'whitespace-nowrap',
            cell: (role) =>
              role.admin ? 'Tất cả' : `${formatCount(role.permissions.length)} quyền`,
          },
          {
            id: 'memberCount',
            header: 'Nhân viên',
            align: 'right',
            cell: ({ id, name, memberCount }) =>
              memberCount > 0 ? (
                <Link
                  to="/users"
                  search={{ roleId: id }}
                  aria-label={`${formatCount(memberCount)} nhân viên là ${name}`}
                  className="text-link hover:underline"
                >
                  {formatCount(memberCount)}
                </Link>
              ) : (
                0
              ),
          },
        ]}
      />
    </div>
  )
}
