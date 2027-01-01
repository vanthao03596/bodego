import { z } from 'zod'

import { m } from '../../lib/text'

export const transferStates = ['waiting', 'matched', 'ignored'] as const
export type TransferState = (typeof transferStates)[number]
export const transferStateLabels: Record<TransferState, string> = {
  waiting: m.bank_transfers_no_order_yet(),
  matched: m.bank_transfers_recorded(),
  ignored: m.bank_transfers_not_for_order(),
}

export const bankTransferSortKeys = ['sentAt', 'amount'] as const
export type BankTransferSortKey = (typeof bankTransferSortKeys)[number]

/** Money that arrived on the shop's bank account, as a watcher reported it. */
export const bankTransferSchema = z.object({
  id: z.number().int(),
  sentAt: z.string(),
  amount: z.number().int(),
  /** What the customer wrote, with what the banks added. */
  content: z.string(),
  bankReference: z.string(),
  /** What it paid for. Null while nobody knows. */
  orderId: z.number().int().nullable(),
  orderNumber: z.string().nullable(),
  /** Staff said that it isn't for an order. */
  ignored: z.boolean(),
})
export type BankTransfer = z.infer<typeof bankTransferSchema>
