import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'

export const transferStatuses = ['in_transit', 'received', 'cancelled'] as const
export type TransferStatus = (typeof transferStatuses)[number]
export const transferStatusLabels: Record<TransferStatus, string> = {
  in_transit: 'On its way',
  received: 'Received',
  cancelled: 'Cancelled',
}
export const transferStatusTones: Record<TransferStatus, BadgeTone> = {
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
  to: z.string(),
  reference: z.string(),
  status: z.enum(transferStatuses),
  /** YYYY-MM-DD */
  expectedOn: z.string().nullable(),
  quantity: z.number().int(),
  received: z.number().int(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
})
export type TransferRow = z.infer<typeof transferRowSchema>

export const transferSchema = transferRowSchema.extend({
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
    }),
  ),
})
export type Transfer = z.infer<typeof transferSchema>

export const supplierLabel = 'A supplier'

export const transferFormSchema = z
  .object({
    /** Empty for a supplier. */
    fromLocationId: z.string().transform((text) => Number(text) || null),
    toLocationId: z.coerce.number<string>().int().positive('Choose a location.'),
    reference: z.string().trim().max(200, 'Keep it under 200 characters.'),
    expectedOn: z.string(),
    items: z
      .array(
        z.object({
          inventoryItemId: z.number(),
          label: z.string(),
          quantity: z.string().transform((text, context) => {
            const quantity = Number(text || NaN)
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
              context.addIssue({ code: 'custom', message: 'Enter how many.' })
            }
            return quantity
          }),
        }),
      )
      .min(1, 'Add at least one product.'),
  })
  .superRefine((form, context) => {
    if (form.fromLocationId === form.toLocationId) {
      context.addIssue({
        code: 'custom',
        path: ['toLocationId'],
        message: 'Choose another location than where it comes from.',
      })
    }
  })
  .transform(({ items, ...rest }) => ({
    ...rest,
    items: items.map(({ inventoryItemId, quantity }) => ({ inventoryItemId, quantity })),
  }))
export type TransferForm = z.input<typeof transferFormSchema>
export type TransferInput = z.output<typeof transferFormSchema> & { key: string }
