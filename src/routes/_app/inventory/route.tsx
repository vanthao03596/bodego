import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { RecordField } from '../../../components/form-fields'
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
  head: () => ({ meta: [{ title: pageTitle('Tồn kho') }] }),
  component: InventoryLayout,
})

function InventoryLayout() {
  const { locationId, low } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: locations } = useQuery(allLocationsQuery)
  return (
    <div className="space-y-5">
      <PageHeader title="Tồn kho" description="Mọi biến thể có theo dõi tồn kho." />
      <ListToolbar
        placeholder="Sản phẩm hoặc SKU"
        filtered={low !== undefined || locationId !== undefined}
      >
        <RecordField
          label="Địa điểm"
          emptyLabel="Tất cả địa điểm"
          options={locations?.items ?? []}
          value={locationId}
          onValueChange={(id) =>
            navigate({
              search: (prev) => ({ ...prev, locationId: id ?? undefined, page: 1 }),
              resetScroll: false,
            })
          }
        />
        <FilterChips
          label="Tồn kho"
          param="low"
          options={['true']}
          labels={{ true: 'Còn từ 5 trở xuống' }}
          value={low}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
