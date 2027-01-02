import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { wholeField } from '../../lib/money'
import { dateText } from '../../lib/date-text'
import { variantName } from '../products/model'
import { m } from '../../lib/text'

export const transferStatuses = ['draft', 'in_transit', 'received', 'cancelled'] as const
export type TransferStatus = (typeof transferStatuses)[number]
export const transferStatusLabels: Record<TransferStatus, string> = {
  draft: m.draft(),
  in_transit: m.transfers_in_transit(),
  received: m.received(),
  cancelled: m.cancelled(),
}
export const transferStatusTones: Record<TransferStatus, BadgeTone> = {
  draft: 'gray',
  in_transit: 'amber',
  received: 'green',
  cancelled: 'gray',
}

export const transferSortKeys = ['createdAt', 'expectedOn'] as const
export type TransferSortKey = (typeof transferSortKeys)[number]

export const transferRowSchema = z.object({
  id: z.number().int(),
  /** Null: goods from a supplier. */
  from: z.string().nullable(),
  /** Null too when nobody said which one. */
  supplier: z.string().nullable(),
  to: z.string(),
  /** The purchase order that brought it. */
  purchaseOrderId: z.number().int().nullable(),
  reference: z.string(),
  status: z.enum(transferStatuses),
  /** YYYY-MM-DD */
  expectedOn: z.string().nullable(),
  quantity: z.number().int(),
  /** Into stock. Can be more than `quantity`, when a supplier sent extra. */
  received: z.number().int(),
  /** Arrived broken or wrong, and went into no stock. */
  rejected: z.number().int(),
  /** Aren't coming. */
  cancelled: z.number().int(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
})
export type TransferRow = z.infer<typeof transferRowSchema>

export const transferSchema = transferRowSchema.extend({
  fromLocationId: z.number().int().nullable(),
  toLocationId: z.number().int(),
  supplierId: z.number().int().nullable(),
  /** The order that waits for it. */
  orderId: z.number().int().nullable(),
  actor: z.string().nullable(),
  lines: z.array(
    z.object({
      id: z.number().int(),
      inventoryItemId: z.number().int(),
      /** Null when the product was deleted. */
      productTitle: z.string().nullable(),
      variantTitle: z.string().nullable(),
      sku: z.string().nullable(),
      quantity: z.number().int(),
      received: z.number().int(),
      rejected: z.number().int(),
      cancelled: z.number().int(),
      /** Still to come. */
      remaining: z.number().int(),
    }),
  ),
  /** What arrived when, or was given up on. The latest first. */
  receipts: z.array(
    z.object({
      id: z.number().int(),
      createdAt: z.string(),
      actor: z.string().nullable(),
      lines: z.array(
        z.object({
          lineId: z.number().int(),
          accepted: z.number().int(),
          rejected: z.number().int(),
          cancelled: z.number().int(),
          note: z.string(),
          /** What a unit cost before and after. Null when that didn't change, or for people who can't see it. */
          costBefore: z.number().int().nullable(),
          costAfter: z.number().int().nullable(),
        }),
      ),
    }),
  ),
})
export type Transfer = z.infer<typeof transferSchema>
export type TransferLine = Transfer['lines'][number]

export const supplierLabel = m.supplier()
export const originOf = ({ from, supplier }: Pick<TransferRow, 'from' | 'supplier'>) =>
  from ?? supplier ?? supplierLabel

export const transferLineName = ({ productTitle, variantTitle }: TransferLine) =>
  productTitle === null ? m.transfers_deleted_product() : variantName(productTitle, variantTitle)

export const transferFormSchema = z
  .object({
    /** Empty for a supplier. */
    fromLocationId: z.string().transform((text) => Number(text) || null),
    supplierId: z.string().transform((text) => Number(text) || null),
    toLocationId: z.coerce.number<string>().int().positive(m.choose_location()),
    reference: z.string().trim().max(200),
    expectedOn: dateText(),
    items: z
      .array(
        z.object({
          inventoryItemId: z.number(),
          label: z.string(),
          quantity: wholeField(1, 1_000_000, m.enter_quantity()),
        }),
      )
      .min(1, m.add_at_least_one_product()),
  })
  .superRefine((form, context) => {
    if (form.fromLocationId === form.toLocationId) {
      context.addIssue({
        code: 'custom',
        path: ['toLocationId'],
        message: m.transfers_choose_another_location(),
      })
    }
  })
  .transform(({ items, supplierId, ...rest }) => ({
    ...rest,
    supplierId: rest.fromLocationId === null ? supplierId : null,
    items: items.map(({ inventoryItemId, quantity }) => ({ inventoryItemId, quantity })),
  }))
export type TransferForm = z.input<typeof transferFormSchema>
export type TransferInput = z.output<typeof transferFormSchema> & {
  /** Nothing leaves yet. */
  draft: boolean
}

export const blankTransfer: TransferForm = {
  fromLocationId: '',
  supplierId: '',
  toLocationId: '',
  reference: '',
  expectedOn: '',
  items: [],
}

export const toTransferForm = (transfer: Transfer): TransferForm => ({
  fromLocationId: String(transfer.fromLocationId ?? ''),
  supplierId: String(transfer.supplierId ?? ''),
  toLocationId: String(transfer.toLocationId),
  reference: transfer.reference,
  expectedOn: transfer.expectedOn ?? '',
  items: transfer.lines.map((line) => ({
    inventoryItemId: line.inventoryItemId,
    label: transferLineName(line),
    quantity: String(line.quantity),
  })),
})
