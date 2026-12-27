import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Card } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { rolesResource } from '../../../features/roles/api'
import type { Role, RoleInput } from '../../../features/roles/api'
import { formatCount } from '../../../lib/format'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { RoleForm } from './-components/role-form'

export const Route = createFileRoute('/_app/roles_/$roleId')({
  params: {
    parse: ({ roleId }) => ({ roleId: parseIdParam(roleId) }),
    stringify: ({ roleId }) => ({ roleId: String(roleId) }),
  },
  context: ({ params }) => ({ recordQuery: rolesResource.queries.detail(params.roleId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.name ?? 'Vai trò', 'Vai trò') }],
  }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Không tìm thấy vai trò"
      description="Không có vai trò nào với mã này. Có thể đã bị xóa."
      action={<ButtonLink to="/roles">Tất cả vai trò</ButtonLink>}
    />
  ),
  component: RolePage,
})

const toForm = ({ name, description, permissions }: Role): RoleInput => ({
  name,
  description,
  permissions,
})

function RolePage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: role } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(rolesResource.mutations.update(role.id))
  const members =
    role.memberCount > 0
      ? `${formatCount(role.memberCount)} nhân viên có vai trò này.`
      : 'Chưa nhân viên nào có vai trò này.'

  return (
    <div key={role.id} className="max-w-short space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/roles" variant="ghost" size="sm" className="flush-l">
            Tất cả vai trò
          </ButtonLink>
        }
        title={role.name}
        description={
          role.admin || role.memberCount === 0
            ? members
            : `${members} Thay đổi có hiệu lực với họ ngay khi bạn lưu.`
        }
        actions={
          !role.admin && (
            <>
              <ButtonLink to="/roles/new" search={{ from: role.id }}>
                Nhân bản
              </ButtonLink>
              {role.memberCount === 0 && (
                <DeleteButton
                  needs="admin"
                  name={role.name}
                  description="Không thể hoàn tác thao tác này."
                  mutation={rolesResource.mutations.remove(role.id)}
                  queryKey={recordQuery.queryKey}
                  leave={() => navigate({ to: '/roles', ignoreBlocker: true })}
                />
              )}
            </>
          )
        }
      />
      {role.admin ? (
        <Card className="p-card text-sm">
          Vai trò này làm được mọi việc, và là vai trò duy nhất quản lý được nhân viên và vai trò.
          Không sửa hay xóa được.
        </Card>
      ) : (
        <RoleForm
          values={toForm(role)}
          record={role}
          submitLabel="Lưu thay đổi"
          saving={save.isPending}
          error={save.error}
          onSubmit={(_values, changes, reset, opened) =>
            save.mutate(withSeen(changes, opened), {
              onSuccess: (saved) => {
                reset(toForm(saved))
                toast.success(`Đã lưu ${saved.name}.`)
              },
            })
          }
        />
      )}
    </div>
  )
}
