import { createResource } from '../../lib/crud/resource'
import { supplierSchema } from './model'
import type { Supplier, SupplierInput } from './model'

export const suppliersResource = createResource<Supplier, SupplierInput, Partial<SupplierInput>>({
  key: 'suppliers',
  path: '/suppliers',
  schema: supplierSchema,
})

/** For choosing one for something new. */
export const activeSuppliersQuery = suppliersResource.queries.list({
  active: 'true',
  sort: 'name',
  pageSize: 100,
})

/** The active ones, and the one that was chosen before it stopped being active. */
export const suppliersWith = (
  active: ReadonlyArray<{ id: number; name: string }>,
  chosen: { id: number; name: string } | undefined,
) => (chosen && !active.some(({ id }) => id === chosen.id) ? [...active, chosen] : active)
