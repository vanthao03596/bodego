import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { allGroupsQuery } from '../../../features/customers/api'
import { priceListsResource } from '../../../features/price-lists/api'
import { toPriceListForm } from '../../../features/price-lists/model'
import { PriceListForm } from '../../../features/price-lists/price-list-form'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'

export const Route = createFileRoute('/_app/price-lists_/$priceListId')({
  params: {
    parse: ({ priceListId }) => ({ priceListId: parseIdParam(priceListId) }),
    stringify: ({ priceListId }) => ({ priceListId: String(priceListId) }),
  },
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
    meta: [{ title: pageTitle(loaderData ? loaderData.name : 'Price list', 'Price lists') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Price list not found"
      description="There's no price list with that ID. It may have been deleted."
      action={<ButtonLink to="/price-lists">All price lists</ButtonLink>}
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
    // Another price list is another form.
    <div key={record.id} className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/price-lists" variant="ghost" size="sm" className="-ml-2.5">
            All price lists
          </ButtonLink>
        }
        title={name}
        actions={
          <DeleteButton
            name={name}
            description="Its customers pay the normal prices again. Orders that were already placed keep theirs."
            mutation={priceListsResource.mutations.remove(record.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/price-lists', ignoreBlocker: true })}
          />
        }
      />
      <PriceListForm
        values={toPriceListForm(record)}
        submitLabel={save.isPending ? 'Saving' : 'Save changes'}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset) =>
          save.mutate(changes, {
            onSuccess: (saved) => {
              reset(toPriceListForm(saved))
              toast.success(`Saved ${saved.name}.`)
            },
          })
        }
      />
    </div>
  )
}
