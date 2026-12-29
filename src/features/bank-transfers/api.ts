import { createResource } from '../../lib/crud/resource'
import { bankTransferSchema } from './model'
import type { BankTransfer } from './model'

export const bankTransfersResource = createResource<BankTransfer, never, { ignored: boolean }>({
  key: 'bank-transfers',
  path: '/bank-transfers',
  schema: bankTransferSchema,
})

/** Records the money as a payment of the order. */
export const chooseOrder = (id: number) =>
  bankTransfersResource.action<{ orderId: number }>(id, 'order')
