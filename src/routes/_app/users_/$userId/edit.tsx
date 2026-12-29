import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'

import { ButtonLink } from '../../../../components/links'
import { toast } from '../../../../components/toaster'
import { allRolesQuery } from '../../../../features/roles/api'
import { usersResource } from '../../../../features/users/api'
import { loadQuery } from '../../../../lib/route-loading'
import { UserForm } from '../-components/user-form'
import { m } from '../../../../lib/text'

export const Route = createFileRoute('/_app/users_/$userId/edit')({
  loader: ({ context }) => loadQuery(context.queryClient, allRolesQuery),
  component: EditUser,
})

function EditUser() {
  const { userQueryOptions } = Route.useRouteContext()
  const { data: user } = useSuspenseQuery(userQueryOptions)
  const navigate = Route.useNavigate()
  const router = useRouter()

  const save = useMutation(usersResource.mutations.update(user.id))
  const saving = save.isPending || save.isSuccess

  return (
    <UserForm
      values={{ name: user.name, email: user.email, roleId: user.roleId, status: user.status }}
      submitLabel={m.save_changes()}
      saving={saving}
      error={save.error}
      emailHint={m.users_changing_email_gives_account()}
      cancel={
        <ButtonLink to="/users/$userId" params={{ userId: user.id }}>
          {m.cancel()}
        </ButtonLink>
      }
      // Only the edited fields, so saving never undoes someone else's change to another one.
      onSubmit={(_values, changes) =>
        save.mutate(changes, {
          onSuccess: async (saved) => {
            toast.success(m.users_saved_changes_to({ name: saved.name }))
            // The document title comes from this user's loader data, so that
            // loader runs again (it answers from the cache). Only that one: an
            // invalidated route shows its pending skeleton at once on the next
            // visit, without waiting `defaultPendingMs`, so invalidating every
            // route would flash the users list's skeleton.
            await router.invalidate({
              filter: (match) =>
                match.routeId === '/_app/users_/$userId' && match.params.userId === user.id,
            })
            await navigate({
              to: '/users/$userId',
              params: { userId: user.id },
              ignoreBlocker: true,
            })
          },
        })
      }
    />
  )
}
