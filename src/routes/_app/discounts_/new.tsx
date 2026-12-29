import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allGroupsQuery } from '../../../features/customers/api'
import { discountsResource } from '../../../features/discounts/api'
import { blankDiscount } from '../../../features/discounts/model'
import { DiscountForm } from './-components/discount-form'
import { loadQuery } from '../../../lib/route-loading'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/discounts_/new')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allGroupsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Thêm khuyến mãi'), t('Khuyến mãi')) }] }),
  pendingComponent: RecordPending,
  component: NewDiscountPage,
})

function NewDiscountPage() {
  const navigate = Route.useNavigate()
  // Fixed for as long as the page is open: it starts at the current time.
  const [blank] = useState(blankDiscount)
  const create = useMutation(discountsResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/discounts" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả khuyến mãi')}
          </ButtonLink>
        }
        title={t('Thêm khuyến mãi')}
      />
      <DiscountForm
        values={blank}
        submitLabel={t('Tạo khuyến mãi')}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(t('Đã tạo {name}.', { name: saved.title }))
              await navigate({
                to: '/discounts/$discountId',
                params: { discountId: saved.id },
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
