import { createResource } from '../../lib/crud/resource'
import { transferRowSchema, transferSchema } from './model'
import type { Transfer, TransferInput, TransferRow } from './model'

export const transfersResource = createResource<Transfer, TransferInput, never, TransferRow>({
  key: 'transfers',
  path: '/transfers',
  schema: transferSchema,
  row: transferRowSchema,
})

const { action } = transfersResource
export const transferActions = {
  receive: (id: number) =>
    action<{ key: string; items: Array<{ lineId: number; quantity: number }> }>(id, 'receive'),
  cancel: (id: number) => action(id, 'cancel'),
}
