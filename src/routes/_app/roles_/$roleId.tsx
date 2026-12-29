import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Card } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { rolesResource } from '../../../features/roles/api'
import type { Role, RoleInput } from '../../../features/roles/api'
import { counted } from '../../../lib/format'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { RoleForm } from './-components/role-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/roles_/$roleId')({
  params: idParam('roleId'),
  context: ({ params }) => ({ recordQuery: rolesResource.queries.detail(params.roleId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.name ?? m.role(), m.roles()) }],
  }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.roles_not_found()}
      description={m.roles_theres_no_role()}
      action={<ButtonLink to="/roles">{m.all_roles()}</ButtonLink>}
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
      ? m.roles_staff_members_have_this_role({ count: counted(role.memberCount) })
      : m.roles_no_staff_member()

  return (
    <div key={role.id} className="max-w-short space-y-page">
      <RecordHeader
        back={<BackLink to="/roles">{m.all_roles()}</BackLink>}
        title={role.name}
        description={
          role.admin || role.memberCount === 0
            ? members
            : `${members} ${m.roles_changes_apply_to_them()}`
        }
        actions={
          !role.admin && (
            <>
              <ButtonLink to="/roles/new" search={{ from: role.id }}>
                {m.roles_duplicate()}
              </ButtonLink>
              {role.memberCount === 0 && (
                <DeleteButton
                  needs="admin"
                  name={role.name}
                  description={m.this_cant_be_undone()}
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
        <Card className="p-card text-sm">{m.roles_this_role_can_do_everything()}</Card>
      ) : (
        <RoleForm
          values={toForm(role)}
          record={role}
          submitLabel={m.save_changes()}
          saving={save.isPending}
          error={save.error}
          onSubmit={(_values, changes, reset, opened) =>
            save.mutate(withSeen(changes, opened), {
              onSuccess: (saved) => {
                reset(toForm(saved))
                toast.success(m.saved_name({ name: saved.name }))
              },
            })
          }
        />
      )}
    </div>
  )
}
