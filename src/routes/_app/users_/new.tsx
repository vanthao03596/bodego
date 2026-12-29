import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { BackLink, ButtonLink } from '../../../components/links'
import { toast } from '../../../components/toaster'
import { RecordHeader } from '../../../components/record'
import { pageTitle } from '../../../config/app'
import { allRolesQuery } from '../../../features/roles/api'
import { usersResource } from '../../../features/users/api'
import type { UserFormValues } from '../../../features/users/model'
import { loadQuery } from '../../../lib/route-loading'
import { UserForm } from './-components/user-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/users_/new')({
  loader: ({ context }) => loadQuery(context.queryClient, allRolesQuery),
  head: () => ({ meta: [{ title: pageTitle(m.users_add_staff_member(), m.staff()) }] }),
  component: NewUserPage,
})

const blankUser: UserFormValues = { name: '', email: '', roleId: 0, status: 'invited' }

function NewUserPage() {
  const navigate = Route.useNavigate()

  const create = useMutation(usersResource.mutations.create())

  return (
    <div className="max-w-2xl space-y-page">
      <RecordHeader
        back={<BackLink to="/users">{m.users_all_staff()}</BackLink>}
        title={m.users_add_staff_member()}
        description={m.users_they_can_now_sign()}
      />
      <UserForm
        values={blankUser}
        submitLabel={
          create.isPending || create.isSuccess ? m.users_adding() : m.users_add_staff_member()
        }
        // Stays locked after a successful save, until the navigation away unmounts the form.
        saving={create.isPending || create.isSuccess}
        error={create.error}
        cancel={<ButtonLink to="/users">{m.cancel()}</ButtonLink>}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (user) => {
              toast.success(m.added_name({ name: user.name }))
              await navigate({
                to: '/users/$userId',
                params: { userId: user.id },
                // Back from the new user returns to the list, not to an empty form.
                replace: true,
                ignoreBlocker: true,
              })
            },
          })
        }
      />
    </div>
  )
}
