import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { zonesResource } from '../../../features/shipping/api'
import { toZoneForm } from '../../../features/shipping/model'
import { ZoneForm } from '../../../features/shipping/zone-form'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'

export const Route = createFileRoute('/_app/shipping_/$zoneId')({
  params: {
    parse: ({ zoneId }) => ({ zoneId: parseIdParam(zoneId) }),
    stringify: ({ zoneId }) => ({ zoneId: String(zoneId) }),
  },
  context: ({ params }) => ({ recordQuery: zonesResource.queries.detail(params.zoneId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData ? loaderData.name : 'Zone', 'Shipping') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Zone not found"
      description="There's no zone with that ID. It may have been deleted."
      action={<ButtonLink to="/shipping">All zones</ButtonLink>}
    />
  ),
  component: ZonePage,
})

function ZonePage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: record } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(zonesResource.mutations.update(record.id))
  const name = record.name

  return (
    // Another zone is another form.
    <div key={record.id} className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/shipping" variant="ghost" size="sm" className="-ml-2.5">
            All zones
          </ButtonLink>
        }
        title={name}
        actions={
          <>
            <DeleteButton
              name={name}
              description="Customers there can no longer order with shipping, unless another zone covers them."
              mutation={zonesResource.mutations.remove(record.id)}
              queryKey={recordQuery.queryKey}
              leave={() => navigate({ to: '/shipping', ignoreBlocker: true })}
            />
          </>
        }
      />
      <ZoneForm
        values={toZoneForm(record)}
        submitLabel={save.isPending ? 'Saving' : 'Save changes'}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset) =>
          save.mutate(changes, {
            onSuccess: (saved) => {
              reset(toZoneForm(saved))
              toast.success(`Saved ${saved.name}.`)
            },
          })
        }
      />
    </div>
  )
}
