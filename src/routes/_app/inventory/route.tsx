import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { RecordField } from '../../../components/form-fields'
import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery, inventoryResource } from '../../../features/inventory/api'
import { inventorySortKeys } from '../../../features/inventory/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('Tồn kho')) }] }),
  component: InventoryLayout,
})

function InventoryLayout() {
  const { q, locationId, low, idle } = Route.useSearch()
  const canEdit = useCan('inventory.adjust')
  const navigate = Route.useNavigate()
  const { data: locations } = useQuery(allLocationsQuery)
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Tồn kho')}
        description={t('Mọi biến thể có theo dõi tồn kho.')}
        actions={
          canEdit && (
            <ButtonLink to="/inventory/count" search={{ q, locationId, low, idle }}>
              {t('Kiểm kho')}
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        list="inventory"
        columns={columns}
        file={{ name: t('ton-kho'), rows: inventoryResource.api.export }}
        placeholder={t('Sản phẩm hoặc SKU')}
        filters={[low, idle, locationId]}
      >
        <RecordField
          label={t('Địa điểm // one')}
          emptyLabel={t('Tất cả địa điểm')}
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
          label={t('Tồn kho // how many')}
          param="low"
          options={['true']}
          labels={{ true: t('Hết trong 14 ngày') }}
          value={low}
        />
        <FilterChips
          label={t('Hàng tồn lâu')}
          param="idle"
          options={['true']}
          labels={{ true: t('60 ngày không ai mua') }}
          value={idle}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
