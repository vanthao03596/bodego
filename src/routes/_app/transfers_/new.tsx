import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery } from '../../../features/inventory/api'
import { transfersResource } from '../../../features/transfers/api'
import { blankTransfer } from '../../../features/transfers/model'
import { loadQuery } from '../../../lib/route-loading'
import { useOnceKey } from '../../../lib/use-once-key'
import { TransferForm } from './-components/transfer-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/transfers_/new')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allLocationsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Tạo phiếu chuyển'), t('Chuyển kho')) }] }),
  pendingComponent: RecordPending,
  component: NewTransferPage,
})

function NewTransferPage() {
  const navigate = Route.useNavigate()
  const key = useOnceKey()
  const create = useMutation(transfersResource.mutations.create())
  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/transfers" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả phiếu chuyển')}
          </ButtonLink>
        }
        title={t('Tạo phiếu chuyển')}
        description={t(
          'Hàng được tính là sắp về cho đến khi bạn nhận. Nếu chuyển từ địa điểm khác, hàng rời kho ở đó ngay.',
        )}
      />
      <TransferForm
        values={blankTransfer}
        submitLabel={t('Tạo phiếu chuyển')}
        // Stays locked after a successful save, until the navigation away unmounts the form.
        saving={create.isPending || create.isSuccess}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(
            { key, ...values },
            {
              onSuccess: async ({ id }) => {
                toast.success(
                  values.draft
                    ? t('Đã lưu nháp phiếu chuyển #{id}.', { id })
                    : t('Đã tạo phiếu chuyển #{id}.', { id }),
                )
                await navigate({
                  to: '/transfers/$transferId',
                  params: { transferId: id },
                  replace: true,
                  ignoreBlocker: true,
                })
              },
            },
          )
        }
      />
    </div>
  )
}
