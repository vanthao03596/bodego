import { createResource } from '../../lib/crud/resource'
import { inventoryItemSchema, locationInputSchema, locationSchema, stockRowSchema } from './model'
import type { InventoryItem, StockRow } from './model'

export const inventoryResource = createResource<InventoryItem, never, never, StockRow>({
  key: 'inventory',
  path: '/inventory',
  schema: inventoryItemSchema,
  row: stockRowSchema,
})

export const locationsResource = createResource({
  key: 'locations',
  path: '/locations',
  schema: locationSchema,
  input: { create: locationInputSchema, update: locationInputSchema.partial() },
})

/** For choosing a location: a shop has a handful of them. */
export const allLocationsQuery = locationsResource.queries.list({ pageSize: 100 })
