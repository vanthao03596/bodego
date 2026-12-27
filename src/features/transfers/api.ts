import { createResource } from '../../lib/crud/resource'
import { transferRowSchema, transferSchema } from './model'
import type { Transfer, TransferInput, TransferRow } from './model'

export const transfersResource = createResource<
  Transfer,
  TransferInput & { key: string },
  TransferInput,
  TransferRow
>({
  key: 'transfers',
  path: '/transfers',
  schema: transferSchema,
  row: transferRowSchema,
})

interface Arrival {
  key: string
  /** Takes in more than the transfer says. Only from a supplier. */
  allowExtra?: true
  items: Array<{
    lineId: number
    /** Into stock. */
    quantity: number
    /** Broken or wrong, and what was wrong with them. */
    rejected?: number
    note?: string
  }>
}

const { action } = transfersResource
export const transferActions = {
  receive: (id: number) => action<Arrival>(id, 'receive'),
  cancel: (id: number) => action(id, 'cancel'),
}
