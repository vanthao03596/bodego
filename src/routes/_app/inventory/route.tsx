import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar, RecordFilter } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery, inventoryResource } from '../../../features/inventory/api'
import { inventorySortKeys } from '../../../features/inventory/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { m } from '../../../lib/text'

const search = createListSearch({
  sortKeys: inventorySortKeys,
  defaultSort: 'product',
  filters: {
    locationId: z.number().int().positive().optional().catch(undefined),
    low: z.literal('true').optional().catch(undefined),
    idle: z.literal('true').optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/inventory')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  loader: ({ context }) => deferQuery(context.queryClient, allLocationsQuery),
  head: () => ({ meta: [{ title: pageTitle(m.inventory()) }] }),
  component: InventoryLayout,
})

function InventoryLayout() {
  const { q, locationId, low, idle } = Route.useSearch()
  const canEdit = useCan('inventory.adjust')
  const { data: locations } = useQuery(allLocationsQuery)
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.inventory()}
        description={m.inventory_every_variant_with_its_stock()}
        actions={
          canEdit && (
            <ButtonLink to="/inventory/count" search={{ q, locationId, low, idle }}>
              {m.stock_count()}
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        list="inventory"
        columns={columns}
        file={{ name: m.filename_inventory(), rows: inventoryResource.api.export }}
        placeholder={m.product_or_sku()}
        filters={[low, idle, locationId]}
      >
        <RecordFilter
          label={m.location()}
          emptyLabel={m.inventory_all_locations()}
          param="locationId"
          options={locations?.items ?? []}
          value={locationId}
        />
        <FilterChips
          label={m.stock()}
          param="low"
          options={['true']}
          labels={{ true: m.inventory_runs_out_within_14_days() }}
          value={low}
        />
        <FilterChips
          label={m.inventory_slow_stock()}
          param="idle"
          options={['true']}
          labels={{ true: m.not_sold_for_60_days() }}
          value={idle}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
