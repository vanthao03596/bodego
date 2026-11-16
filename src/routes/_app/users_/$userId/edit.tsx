import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'

import { ButtonLink } from '../../../../components/links'
import { usersResource } from '../../../../features/users/api'
import type { UserInput } from '../../../../features/users/model'
import { UserForm } from '../../../../features/users/user-form'

export const Route = createFileRoute('/_app/users_/$userId/edit')({
  component: EditUser,
})

function EditUser() {
  const { userQueryOptions } = Route.useRouteContext()
  const { data: user } = useSuspenseQuery(userQueryOptions)
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const router = useRouter()

  const save = useMutation({
    mutationFn: (values: UserInput) => usersResource.api.update(user.id, values),
    onSuccess: async () => {
      // Refetches what's on screen (this user) before the mutation settles, so
      // the overview shows the saved values immediately.
      await usersResource.invalidate(queryClient)
      // The document title comes from this user's loader data, so that loader
      // runs again too. Only that one: an invalidated route shows its pending
      // skeleton at once on the next visit, without waiting `defaultPendingMs`,
      // so invalidating every route would flash the users list's skeleton.
      await router.invalidate({
        filter: (match) => match.routeId === '/_app/users_/$userId' && match.params.userId === user.id,
      })
    },
  })
  const saving = save.isPending || save.isSuccess

  return (
    <UserForm
      initialValues={{ name: user.name, email: user.email, role: user.role, status: user.status }}
      submitLabel={saving ? 'Saving' : 'Save changes'}
      saving={saving}
      error={save.error}
      cancel={
        <ButtonLink to="/users/$userId" params={{ userId: user.id }}>
          Cancel
        </ButtonLink>
      }
      onSubmit={(values) =>
        save.mutate(values, {
          onSuccess: () =>
            navigate({ to: '/users/$userId', params: { userId: user.id }, ignoreBlocker: true }),
        })
      }
    />
  )
}
