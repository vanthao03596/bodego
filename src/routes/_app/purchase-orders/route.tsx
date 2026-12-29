import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { RecordField } from '../../../components/form-fields'
import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { purchaseOrdersResource } from '../../../features/purchase-orders/api'
import {
  purchaseSortKeys,
  purchaseStatusLabels,
  purchaseStatuses,
} from '../../../features/purchase-orders/model'
import { suppliersResource } from '../../../features/suppliers/api'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

const search = createListSearch({
  sortKeys: purchaseSortKeys,
  defaultSort: 'createdAt',
  defaultDir: 'desc',
  filters: {
    status: z.array(z.enum(purchaseStatuses)).default([]).catch([]),
    supplierId: z.number().int().positive().optional().catch(undefined),
  },
})

const allSuppliersQuery = suppliersResource.queries.list({ sort: 'name', pageSize: 100 })

export const Route = createFileRoute('/_app/purchase-orders')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, status: [] })] },
  loader: ({ context }) => deferQuery(context.queryClient, allSuppliersQuery),
  head: () => ({ meta: [{ title: pageTitle(t('Đơn nhập hàng')) }] }),
  component: PurchaseOrdersLayout,
})

function PurchaseOrdersLayout() {
  const { status, supplierId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: suppliers } = useQuery(allSuppliersQuery)
  const canEdit = useCan('purchases.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Đơn nhập hàng')}
        description={t(
          'Hàng đặt mua từ nhà cung cấp. Đặt xong, hàng được tính là đang về cho đến khi kho nhận.',
        )}
        actions={
          canEdit && (
            <ButtonLink to="/purchase-orders/new" variant="primary">
              <PlusIcon />
              {t('Tạo đơn nhập')}
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        list="purchase-orders"
        columns={columns}
        file={{ name: t('don-nhap-hang'), rows: purchaseOrdersResource.api.export }}
        placeholder={t('Số đơn, mã tham chiếu hoặc nhà cung cấp')}
        filters={[status, supplierId]}
      >
        <FilterChips
          label={t('Trạng thái')}
          param="status"
          options={purchaseStatuses}
          labels={purchaseStatusLabels}
          value={status}
        />
        <RecordField
          label={t('Nhà cung cấp // one')}
          emptyLabel={t('Mọi nhà cung cấp')}
          options={suppliers?.items ?? []}
          value={supplierId}
          onValueChange={(id) =>
            navigate({
              search: (prev) => ({ ...prev, supplierId: id ?? undefined, page: 1 }),
              resetScroll: false,
            })
          }
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
