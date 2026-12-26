import { mutationOptions } from '@tanstack/react-query'

import { http } from '../../lib/api/http'
import { createResource } from '../../lib/crud/resource'
import {
  inventoryItemSchema,
  locationInputSchema,
  locationSchema,
  stockCountsSchema,
  stockRowSchema,
} from './model'
import type { AdjustmentReason, InventoryItem, StockRow } from './model'

export const inventoryResource = createResource<InventoryItem, never, never, StockRow>({
  key: 'inventory',
  path: '/inventory',
  schema: inventoryItemSchema,
  row: stockRowSchema,
})

interface StockCounts {
  /** The same one for a retry after a lost answer, so that nothing is counted twice. */
  key: string
  locationId: number
  reason: AdjustmentReason
  /** `was` is the stock on hand that the count was compared with. */
  items: Array<{ id: number; was: number; counted: number }>
}

/** Sets what's on hand to what was counted. An item whose stock moved meanwhile is refused. */
export const countStock = () =>
  mutationOptions({
    mutationFn: async ({ items, ...body }: StockCounts) => {
      const results = []
      for (let from = 0; from < items.length; from += 500) {
        const part = { ...body, items: items.slice(from, from + 500) }
        const answer = await http.post('/inventory/counts', stockCountsSchema, { body: part })
        results.push(...answer.results)
      }
      return results
    },
    onSettled: (_results, _error, _body, _onMutateResult, { client }) =>
      inventoryResource.invalidate(client),
  })

export const locationsResource = createResource({
  key: 'locations',
  path: '/locations',
  schema: locationSchema,
  input: { create: locationInputSchema, update: locationInputSchema.partial() },
})

/** For choosing a location: a shop has a handful of them. */
export const allLocationsQuery = locationsResource.queries.list({ pageSize: 100 })
