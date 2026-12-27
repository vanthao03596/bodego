import { queryOptions } from '@tanstack/react-query'

import { http } from '../../lib/api/http'
import { pageSchema } from '../../lib/api/types'
import { createResource } from '../../lib/crud/resource'
import { purchaseItemSchema, purchaseOrderSchema, purchaseRowSchema } from './model'
import type { PurchaseInput, PurchaseOrder, PurchaseRow } from './model'

export const purchaseOrdersResource = createResource<
  PurchaseOrder,
  PurchaseInput & { key: string },
  Partial<PurchaseInput>,
  PurchaseRow
>({
  key: 'purchase-orders',
  path: '/purchase-orders',
  schema: purchaseOrderSchema,
  row: purchaseRowSchema,
})

const itemPageSchema = pageSchema(purchaseItemSchema)

/** Finds what can be ordered, first what this supplier sold before. */
export const purchaseItemSearch = (q: string, supplierId: number | undefined) =>
  queryOptions({
    queryKey: [purchaseOrdersResource.key, 'items', q, supplierId ?? null],
    queryFn: ({ signal }) =>
      http.get('/purchase-items', itemPageSchema, {
        query: { q, supplierId, pageSize: 25 },
        signal,
      }),
  })
