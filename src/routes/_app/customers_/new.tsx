import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allGroupsQuery, customersResource } from '../../../features/customers/api'
import { customerName, toAddressForm } from '../../../features/customers/model'
import type { CustomerForm as Values } from '../../../features/customers/model'
import { CustomerForm } from './-components/customer-form'
import { loadQuery } from '../../../lib/route-loading'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/customers_/new')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allGroupsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Thêm khách hàng'), t('Khách hàng')) }] }),
  pendingComponent: RecordPending,
  component: NewCustomerPage,
})

const blank = (): Values => ({
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  state: 'guest',
  acceptsMarketing: false,
  groupIds: [],
  addresses: [toAddressForm(null)],
})

function NewCustomerPage() {
  const navigate = Route.useNavigate()
  const create = useMutation(customersResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/customers" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả khách hàng')}
          </ButtonLink>
        }
        title={t('Thêm khách hàng')}
      />
      <CustomerForm
        values={blank()}
        submitLabel={t('Tạo khách hàng')}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(t('Đã tạo {name}.', { name: customerName(saved) }))
              await navigate({
                to: '/customers/$customerId',
                params: { customerId: saved.id },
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
