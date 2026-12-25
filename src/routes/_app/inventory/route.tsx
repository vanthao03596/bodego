import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { SelectField } from '../../../components/form-fields'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery } from '../../../features/inventory/api'
import { inventorySortKeys } from '../../../features/inventory/model'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'

const search = createListSearch({
  sortKeys: inventorySortKeys,
  defaultSort: 'product',
  filters: {
    locationId: z.number().int().positive().optional().catch(undefined),
    low: z.literal('true').optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/inventory')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  loader: ({ context }) => deferQuery(context.queryClient, allLocationsQuery),
  head: () => ({ meta: [{ title: pageTitle('Inventory') }] }),
  component: InventoryLayout,
})

function InventoryLayout() {
  const { locationId, low } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: locations } = useQuery(allLocationsQuery)
  return (
    <div className="space-y-5">
      <PageHeader title="Inventory" description="Every variant that tracks its stock." />
      <ListToolbar
        placeholder="Product or SKU"
        filtered={low !== undefined || locationId !== undefined}
      >
        <SelectField
          label="Location"
          value={locationId ?? ''}
          onChange={(event) =>
            navigate({
              search: (prev) => ({
                ...prev,
                locationId: Number(event.target.value) || undefined,
                page: 1,
              }),
              resetScroll: false,
            })
          }
        >
          <option value="">All locations</option>
          {locations?.items.map((location) => (
            <option key={location.id} value={location.id}>
              {location.name}
            </option>
          ))}
        </SelectField>
        <FilterChips
          label="Stock"
          param="low"
          options={['true']}
          labels={{ true: '5 or fewer left' }}
          value={low}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
