import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { AddLink } from '../../../components/links'
import { FilterChips, ListToolbar, RecordFilter } from '../../../components/list'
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

const allSuppliersQuery = suppliersResource.queries.all({ sort: 'name' })

export const Route = createFileRoute('/_app/purchase-orders')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, status: [] })] },
  loader: ({ context }) => deferQuery(context.queryClient, allSuppliersQuery),
  head: () => ({ meta: [{ title: pageTitle(t('Đơn nhập hàng')) }] }),
  component: PurchaseOrdersLayout,
})

function PurchaseOrdersLayout() {
  const { status, supplierId } = Route.useSearch()
  const { data: suppliers } = useQuery(allSuppliersQuery)
  const canEdit = useCan('purchases.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Đơn nhập hàng')}
        description={t(
          'Hàng đặt mua từ nhà cung cấp. Đặt xong, hàng được tính là đang về cho đến khi kho nhận.',
        )}
        actions={canEdit && <AddLink to="/purchase-orders/new">{t('Tạo đơn nhập')}</AddLink>}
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
        <RecordFilter
          label={t('Nhà cung cấp // one')}
          emptyLabel={t('Mọi nhà cung cấp')}
          param="supplierId"
          options={suppliers?.items ?? []}
          value={supplierId}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
