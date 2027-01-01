import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { DataTable } from '../../components/data-table'
import { AddLink, RowLink } from '../../components/links'
import { EmptyState, ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allZonesQuery } from '../../features/shipping/api'
import { describeMethod, describeRegions } from '../../features/shipping/model'
import { companiesQuery, connectionsQuery } from '../../features/carriers/api'
import { allLocationsQuery } from '../../features/inventory/api'
import { regionQuery } from '../../features/regional/api'
import { useCan } from '../../lib/auth/auth'
import { allows } from '../../lib/auth/session'
import { shopCountry } from '../../lib/region'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'
import { CarrierConnection } from './-components/carrier-connection'

export const Route = createFileRoute('/_app/shipping')({
  loader: async ({ context: { queryClient, auth } }) => {
    await Promise.all([
      loadQuery(queryClient, allZonesQuery),
      // They only deliver in Vietnam.
      loadQuery(queryClient, regionQuery).then(async ({ country }) => {
        if (country !== 'VN' || !allows(auth.getUser(), 'settings.edit')) return
        await Promise.all([
          loadQuery(queryClient, connectionsQuery),
          loadQuery(queryClient, companiesQuery),
          loadQuery(queryClient, allLocationsQuery),
        ])
      }),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(m.shipping()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: ShippingPage,
})

function ShippingPage() {
  const { data } = useSuspenseQuery(allZonesQuery)
  const canEdit = useCan('settings.edit')
  const enabled = canEdit && shopCountry() === 'VN'
  const { data: connections } = useQuery({ ...connectionsQuery, enabled })
  const { data: locations } = useQuery({ ...allLocationsQuery, enabled })
  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={m.shipping()}
        description={m.shipping_where_you_deliver_and_what()}
        actions={canEdit && <AddLink to="/shipping/new">{m.shipping_add_zone()}</AddLink>}
      />
      {data.items.length === 0 ? (
        <EmptyState
          title={m.shipping_no_shipping_zones_yet()}
          description={m.shipping_without_zone_orders_that_need()}
        />
      ) : (
        <DataTable
          caption={m.shipping_zones()}
          rows={data.items}
          rowKey={(zone) => zone.id}
          columns={[
            {
              id: 'name',
              header: m.shipping_zone(),
              cell: (zone) => (
                <RowLink to="/shipping/$zoneId" params={{ zoneId: zone.id }}>
                  {zone.name}
                </RowLink>
              ),
            },
            { id: 'regions', phone: 'plain', header: m.shipping_places(), cell: describeRegions },
            {
              id: 'methods',
              phone: 'plain',
              header: m.shipping_methods(),
              cell: (zone) => (
                <ul>
                  {zone.methods.map((method) => (
                    <li key={method.id}>{describeMethod(method)}</li>
                  ))}
                </ul>
              ),
            },
          ]}
        />
      )}
      {enabled &&
        locations &&
        connections?.map((connection) => (
          <CarrierConnection
            key={connection.carrier}
            connection={connection}
            locations={locations.items}
          />
        ))}
    </div>
  )
}
