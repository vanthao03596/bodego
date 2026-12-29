import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { BackLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { allGroupsQuery } from '../../../features/customers/api'
import { priceListsResource } from '../../../features/price-lists/api'
import { blankPriceList } from '../../../features/price-lists/model'
import { PriceListForm } from './-components/price-list-form'
import { loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/price-lists_/new')({
  loader: async ({ context }) => {
    await Promise.all([
      loadQuery(context.queryClient, allChannelsQuery),
      loadQuery(context.queryClient, allGroupsQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(m.price_lists_add_price_list(), m.price_lists()) }] }),
  pendingComponent: RecordPending,
  component: NewPriceListPage,
})

function NewPriceListPage() {
  const navigate = Route.useNavigate()
  const create = useMutation(priceListsResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/price-lists">{m.price_lists_all_price_lists()}</BackLink>}
        title={m.price_lists_add_price_list()}
      />
      <PriceListForm
        values={blankPriceList}
        submitLabel={m.price_lists_create_price_list()}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(m.created_name({ name: saved.name }))
              await navigate({
                to: '/price-lists/$priceListId',
                params: { priceListId: saved.id },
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
