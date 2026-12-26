import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'

import { ButtonLink } from '../../../../components/links'
import { toast } from '../../../../components/toaster'
import { usersResource } from '../../../../features/users/api'
import { UserForm } from '../../../../features/users/user-form'

export const Route = createFileRoute('/_app/users_/$userId/edit')({
  component: EditUser,
})

function EditUser() {
  const { userQueryOptions } = Route.useRouteContext()
  const { data: user } = useSuspenseQuery(userQueryOptions)
  const navigate = Route.useNavigate()
  const router = useRouter()

  // Caches the saved user from the response, so the overview shows the new
  // values at once without fetching them again.
  const save = useMutation(usersResource.mutations.update(user.id))
  const saving = save.isPending || save.isSuccess

  return (
    <UserForm
      values={{ name: user.name, email: user.email, role: user.role, status: user.status }}
      submitLabel={saving ? 'Đang lưu' : 'Lưu thay đổi'}
      saving={saving}
      error={save.error}
      cancel={
        <ButtonLink to="/users/$userId" params={{ userId: user.id }}>
          Hủy
        </ButtonLink>
      }
      // Only the edited fields, so saving never undoes someone else's change to another one.
      onSubmit={(_values, changes) =>
        save.mutate(changes, {
          onSuccess: async (saved) => {
            toast.success(`Đã lưu thay đổi cho ${saved.name}.`)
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
