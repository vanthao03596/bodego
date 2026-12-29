import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { BackLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery } from '../../../features/inventory/api'
import { transfersResource } from '../../../features/transfers/api'
import { blankTransfer } from '../../../features/transfers/model'
import { loadQuery } from '../../../lib/route-loading'
import { useOnceKey } from '../../../lib/use-once-key'
import { TransferForm } from './-components/transfer-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/transfers_/new')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allLocationsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.transfers_create_transfer(), m.transfers()) }] }),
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
        back={<BackLink to="/transfers">{m.transfers_all_transfers()}</BackLink>}
        title={m.transfers_create_transfer()}
        description={m.transfers_it_counts_as_incoming_until()}
      />
      <TransferForm
        values={blankTransfer}
        submitLabel={m.transfers_create_transfer()}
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
                    ? m.transfers_saved_draft_of_transfer({ id })
                    : m.transfers_created_transfer({ id }),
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
