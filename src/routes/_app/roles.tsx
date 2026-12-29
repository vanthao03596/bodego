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
import { t } from '../../lib/text'

export const Route = createFileRoute('/_app/roles')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allRolesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Vai trò')) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: RolesPage,
})

function RolesPage() {
  const { data } = useSuspenseQuery(allRolesQuery)
  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={t('Vai trò')}
        description={t('Mỗi vai trò là một danh sách việc được làm. Mỗi nhân viên có một vai trò.')}
        actions={
          <ButtonLink to="/roles/new" variant="primary">
            <PlusIcon />
            {t('Thêm vai trò')}
          </ButtonLink>
        }
      />
      <DataTable
        caption={t('Vai trò')}
        rows={data.items}
        rowKey={(role) => role.id}
        columns={[
          {
            id: 'name',
            header: t('Tên'),
            cell: (role) => (
              <RowLink to="/roles/$roleId" params={{ roleId: role.id }}>
                {role.name}
              </RowLink>
            ),
          },
          {
            id: 'description',
            phone: 'plain',
            header: t('Mô tả'),
            className: 'text-muted-foreground',
            cell: (role) => role.description,
          },
          {
            id: 'permissions',
            header: t('Quyền'),
            className: 'whitespace-nowrap',
            cell: (role) =>
              role.admin
                ? t('Tất cả')
                : t('{count} quyền', { count: formatCount(role.permissions.length) }),
          },
          {
            id: 'memberCount',
            header: t('Nhân viên'),
            align: 'right',
            cell: ({ id, name, memberCount }) =>
              memberCount > 0 ? (
                <Link
                  to="/users"
                  search={{ roleId: id }}
                  aria-label={t('{count} nhân viên là {name}', {
                    count: formatCount(memberCount),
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
