import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { toast } from '../../../components/toaster'
import { RecordHeader } from '../../../components/record'
import { pageTitle } from '../../../config/app'
import { allRolesQuery } from '../../../features/roles/api'
import { usersResource } from '../../../features/users/api'
import type { UserFormValues } from '../../../features/users/model'
import { loadQuery } from '../../../lib/route-loading'
import { UserForm } from './-components/user-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/users_/new')({
  loader: ({ context }) => loadQuery(context.queryClient, allRolesQuery),
  head: () => ({ meta: [{ title: pageTitle(t('Thêm nhân viên'), t('Nhân viên')) }] }),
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
    <div className="max-w-2xl space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/users" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả nhân viên')}
          </ButtonLink>
        }
        title={t('Thêm nhân viên')}
        description={t(
          'Từ giờ người này đăng nhập được bằng địa chỉ email này. Hệ thống không gửi email, nên bạn hãy báo cho họ.',
        )}
      />
      <UserForm
        values={blankUser}
        submitLabel={create.isPending || create.isSuccess ? t('Đang thêm') : t('Thêm nhân viên')}
        // Stays locked after a successful save, until the navigation away unmounts the form.
        saving={create.isPending || create.isSuccess}
        error={create.error}
        cancel={<ButtonLink to="/users">{t('Hủy')}</ButtonLink>}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (user) => {
              toast.success(t('Đã thêm {name}.', { name: user.name }))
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
