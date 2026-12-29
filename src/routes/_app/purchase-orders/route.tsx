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
import { m } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(m.purchase_orders()) }] }),
  component: PurchaseOrdersLayout,
})

function PurchaseOrdersLayout() {
  const { status, supplierId } = Route.useSearch()
  const { data: suppliers } = useQuery(allSuppliersQuery)
  const canEdit = useCan('purchases.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.purchase_orders()}
        description={m.purchase_orders_goods_bought_from_suppliers()}
        actions={
          canEdit && <AddLink to="/purchase-orders/new">{m.create_purchase_order()}</AddLink>
        }
      />
      <ListToolbar
        list="purchase-orders"
        columns={columns}
        file={{ name: m.filename_purchase_orders(), rows: purchaseOrdersResource.api.export }}
        placeholder={m.purchase_orders_number_reference_or_supplier()}
        filters={[status, supplierId]}
      >
        <FilterChips
          label={m.status()}
          param="status"
          options={purchaseStatuses}
          labels={purchaseStatusLabels}
          value={status}
        />
        <RecordFilter
          label={m.supplier()}
          emptyLabel={m.purchase_orders_all_suppliers()}
          param="supplierId"
          options={suppliers?.items ?? []}
          value={supplierId}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
