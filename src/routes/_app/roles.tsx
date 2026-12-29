import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { DataTable } from '../../components/data-table'
import { AddLink, RowLink } from '../../components/links'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allRolesQuery } from '../../features/roles/api'
import { counted, formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/roles')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allRolesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.roles()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: RolesPage,
})

function RolesPage() {
  const { data } = useSuspenseQuery(allRolesQuery)
  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={m.roles()}
        description={m.roles_each_role_is_list()}
        actions={<AddLink to="/roles/new">{m.roles_add_role()}</AddLink>}
      />
      <DataTable
        caption={m.roles()}
        rows={data.items}
        rowKey={(role) => role.id}
        columns={[
          {
            id: 'name',
            header: m.name(),
            cell: (role) => (
              <RowLink to="/roles/$roleId" params={{ roleId: role.id }}>
                {role.name}
              </RowLink>
            ),
          },
          {
            id: 'description',
            phone: 'plain',
            header: m.description(),
            className: 'text-muted-foreground',
            cell: (role) => role.description,
          },
          {
            id: 'permissions',
            header: m.permissions(),
            className: 'whitespace-nowrap',
            cell: (role) =>
              role.admin
                ? m.all()
                : m.roles_permissions({ count: counted(role.permissions.length) }),
          },
          {
            id: 'memberCount',
            header: m.staff(),
            align: 'right',
            cell: ({ id, name, memberCount }) =>
              memberCount > 0 ? (
                <Link
                  to="/users"
                  search={{ roleId: id }}
                  aria-label={m.roles_staff_members_with_role({
                    count: counted(memberCount),
                    name,
                  })}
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
