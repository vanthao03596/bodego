import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allRolesQuery, rolesResource } from '../../../features/roles/api'
import { loadQuery } from '../../../lib/route-loading'
import { RoleForm } from './-components/role-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/roles_/new')({
  /** A role to start from. */
  validateSearch: z.object({ from: z.number().int().optional().catch(undefined) }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allRolesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Thêm vai trò'), t('Vai trò')) }] }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  component: NewRolePage,
})

function NewRolePage() {
  const navigate = Route.useNavigate()
  const { from } = Route.useSearch()
  const { data: roles } = useSuspenseQuery(allRolesQuery)
  const original = roles.items.find(({ id }) => id === from)
  const create = useMutation(rolesResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="max-w-short space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/roles" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả vai trò')}
          </ButtonLink>
        }
        title={t('Thêm vai trò')}
        description={original && t('Bắt đầu với các quyền của {name}.', { name: original.name })}
      />
      <RoleForm
        values={{ name: '', description: '', permissions: original?.permissions ?? [] }}
        submitLabel={t('Tạo vai trò')}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(t('Đã tạo {name}.', { name: saved.name }))
              await navigate({
                to: '/roles/$roleId',
                params: { roleId: saved.id },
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
