import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { zonesResource } from '../../../features/shipping/api'
import { toZoneForm } from '../../../features/shipping/model'
import { ZoneForm } from './-components/zone-form'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/shipping_/$zoneId')({
  params: idParam('zoneId'),
  context: ({ params }) => ({ recordQuery: zonesResource.queries.detail(params.zoneId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData ? loaderData.name : m.shipping_zone(), m.shipping()) }],
  }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.shipping_zone_not_found()}
      description={m.shipping_theres_no_zone()}
      action={<ButtonLink to="/shipping">{m.shipping_all_zones()}</ButtonLink>}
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
    <div key={record.id} className="max-w-short space-y-page">
      <RecordHeader
        back={<BackLink to="/shipping">{m.shipping_all_zones()}</BackLink>}
        title={name}
        actions={
          <DeleteButton
            needs="settings.edit"
            name={name}
            description={m.shipping_customers_there_can_no_longer()}
            mutation={zonesResource.mutations.remove(record.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/shipping', ignoreBlocker: true })}
          />
        }
      />
      <ZoneForm
        values={toZoneForm(record)}
        record={record}
        submitLabel={m.save_changes()}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toZoneForm(saved))
              toast.success(m.saved_name({ name: saved.name }))
            },
          })
        }
      />
    </div>
  )
}
