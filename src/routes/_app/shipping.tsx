import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'

import { DataTable } from '../../components/data-table'
import { PlusIcon } from '../../components/icons'
import { ButtonLink } from '../../components/links'
import { EmptyState, ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allZonesQuery } from '../../features/shipping/api'
import { describeMethod, describeRegions } from '../../features/shipping/model'
import { useCanEdit } from '../../lib/auth/auth'
import { loadQuery } from '../../lib/route-loading'

export const Route = createFileRoute('/_app/shipping')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allZonesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Shipping') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: ShippingPage,
})

function ShippingPage() {
  const { data } = useSuspenseQuery(allZonesQuery)
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Shipping"
        description="Where you deliver, and what it costs."
        actions={
          canEdit && (
            <ButtonLink to="/shipping/new" variant="primary">
              <PlusIcon />
              New zone
            </ButtonLink>
          )
        }
      />
      {data.items.length === 0 ? (
        <EmptyState
          title="No shipping zones yet"
          description="Without one, orders with physical products can't be placed."
        />
      ) : (
        <DataTable
          caption="Shipping zones"
          rows={data.items}
          rowKey={(zone) => zone.id}
          columns={[
            {
              id: 'name',
              header: 'Zone',
              cell: (zone) => (
                <Link
                  to="/shipping/$zoneId"
                  params={{ zoneId: zone.id }}
                  className="font-medium hover:underline"
                >
                  {zone.name}
                </Link>
              ),
            },
            { id: 'regions', header: 'Places', cell: describeRegions },
            {
              id: 'methods',
              header: 'Methods',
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
    </div>
  )
}
