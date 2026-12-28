import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { RecordHeader } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { suppliersResource } from '../../../features/suppliers/api'
import { blankSupplier } from '../../../features/suppliers/model'
import { SupplierForm } from './-components/supplier-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/suppliers_/new')({
  head: () => ({ meta: [{ title: pageTitle(t('Thêm nhà cung cấp'), t('Nhà cung cấp')) }] }),
  component: NewSupplierPage,
})

function NewSupplierPage() {
  const navigate = Route.useNavigate()
  const create = useMutation(suppliersResource.mutations.create())
  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/suppliers" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả nhà cung cấp')}
          </ButtonLink>
        }
        title={t('Thêm nhà cung cấp')}
      />
      <SupplierForm
        values={blankSupplier}
        submitLabel={t('Thêm nhà cung cấp')}
        // Stays locked after a successful save, until the navigation away unmounts the form.
        saving={create.isPending || create.isSuccess}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async ({ id, name }) => {
              toast.success(t('Đã thêm {name}.', { name }))
              await navigate({
                to: '/suppliers/$supplierId',
                params: { supplierId: id },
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
