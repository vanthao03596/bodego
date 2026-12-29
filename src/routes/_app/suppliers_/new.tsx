import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { BackLink } from '../../../components/links'
import { RecordHeader } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { suppliersResource } from '../../../features/suppliers/api'
import { blankSupplier } from '../../../features/suppliers/model'
import { SupplierForm } from './-components/supplier-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/suppliers_/new')({
  head: () => ({ meta: [{ title: pageTitle(m.suppliers_add_supplier(), m.suppliers()) }] }),
  component: NewSupplierPage,
})

function NewSupplierPage() {
  const navigate = Route.useNavigate()
  const create = useMutation(suppliersResource.mutations.create())
  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/suppliers">{m.suppliers_all_suppliers()}</BackLink>}
        title={m.suppliers_add_supplier()}
      />
      <SupplierForm
        values={blankSupplier}
        submitLabel={m.suppliers_add_supplier()}
        // Stays locked after a successful save, until the navigation away unmounts the form.
        saving={create.isPending || create.isSuccess}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async ({ id, name }) => {
              toast.success(m.added_name({ name }))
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
