import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ArrowLeftIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { toast } from '../../../components/toaster'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allRolesQuery } from '../../../features/roles/api'
import { usersResource } from '../../../features/users/api'
import type { UserFormValues } from '../../../features/users/model'
import { loadQuery } from '../../../lib/route-loading'
import { UserForm } from './-components/user-form'

export const Route = createFileRoute('/_app/users_/new')({
  loader: ({ context }) => loadQuery(context.queryClient, allRolesQuery),
  head: () => ({ meta: [{ title: pageTitle('Thêm nhân viên', 'Nhân viên') }] }),
  component: NewUserPage,
})

const blankUser: UserFormValues = { name: '', email: '', roleId: 0, status: 'invited' }

function NewUserPage() {
  const navigate = Route.useNavigate()

  // Keeps the cache correct, and caches the new user from the response, so
  // their page opens without a request. Leaving the page is UI work, so it
  // goes in the `mutate` call's own callback below.
  const create = useMutation(usersResource.mutations.create())

  return (
    <div className="space-y-6">
      <ButtonLink to="/users" variant="ghost" size="sm" className="-ml-2.5">
        <ArrowLeftIcon />
        Tất cả nhân viên
      </ButtonLink>
      <PageHeader
        title="Thêm nhân viên"
        description="Từ giờ người này đăng nhập được bằng địa chỉ email này. Hệ thống không gửi email, nên bạn hãy báo cho họ."
      />
      <UserForm
        values={blankUser}
        submitLabel={create.isPending || create.isSuccess ? 'Đang thêm' : 'Thêm nhân viên'}
        // Stays locked after a successful save, until the navigation away unmounts the form.
        saving={create.isPending || create.isSuccess}
        error={create.error}
        cancel={<ButtonLink to="/users">Hủy</ButtonLink>}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (user) => {
              toast.success(`Đã thêm ${user.name}.`)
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
