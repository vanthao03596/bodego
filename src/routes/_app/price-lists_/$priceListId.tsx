import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { allGroupsQuery } from '../../../features/customers/api'
import { priceListsResource } from '../../../features/price-lists/api'
import { toPriceListForm } from '../../../features/price-lists/model'
import { PriceListForm } from './-components/price-list-form'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/price-lists_/$priceListId')({
  params: idParam('priceListId'),
  context: ({ params }) => ({ recordQuery: priceListsResource.queries.detail(params.priceListId) }),
  loader: async ({ context }) => {
    const [record] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      loadQuery(context.queryClient, allChannelsQuery),
      loadQuery(context.queryClient, allGroupsQuery),
    ])
    return record
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: pageTitle(
          loaderData ? loaderData.name : m.price_lists_price_list(),
          m.price_lists(),
        ),
      },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.price_lists_price_list_not_found()}
      description={m.price_lists_theres_no_price_list()}
      action={<ButtonLink to="/price-lists">{m.price_lists_all_price_lists()}</ButtonLink>}
    />
  ),
  component: PriceListPage,
})

function PriceListPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: record } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(priceListsResource.mutations.update(record.id))
  const name = record.name

  return (
    <div key={record.id} className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/price-lists">{m.price_lists_all_price_lists()}</BackLink>}
        title={name}
        actions={
          <DeleteButton
            needs="discounts.edit"
            name={name}
            description={m.price_lists_customers_go_back_to_original()}
            mutation={priceListsResource.mutations.remove(record.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/price-lists', ignoreBlocker: true })}
          />
        }
      />
      <PriceListForm
        values={toPriceListForm(record)}
        record={record}
        submitLabel={m.save_changes()}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toPriceListForm(saved))
              toast.success(m.saved_name({ name: saved.name }))
            },
          })
        }
      />
    </div>
  )
}
