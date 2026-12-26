import { z } from 'zod'

import { addressFormSchema, toAddressForm } from '../customers/model'
import type { Draft } from './api'
import { gateways } from './model'

/** The form for an order that staff enter, e.g. for a customer on the phone. */
export const draftFormSchema = z
  .object({
    lines: z
      .array(
        z.object({
          variantId: z.number(),
          label: z.string(),
          quantity: z.string().transform((text, context) => {
            const quantity = Number(text || NaN)
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) {
              context.addIssue({ code: 'custom', message: 'Enter how many.' })
            }
            return quantity
          }),
        }),
      )
      .min(1, 'Add at least one product.'),
    customer: z.object({ id: z.number(), name: z.string() }).nullable(),
    email: z.union([z.literal(''), z.email('Enter a valid email address.')]),
    phone: z.string().trim().max(30, 'Keep it under 30 characters.'),
    address: addressFormSchema,
    /** Separated by spaces. */
    codes: z.string(),
    shippingMethodId: z.number().nullable(),
    paymentMethod: z.enum(gateways),
    note: z.string().trim().max(1000, 'Keep it under 1000 characters.'),
  })
  .transform(({ customer, address, codes, lines, ...rest }): Draft => ({
    ...rest,
    customerId: customer?.id ?? null,
    address: Object.values(address).some(Boolean) ? address : null,
    codes: codes.split(/[\s,]+/).filter(Boolean),
    lines: lines.map(({ variantId, quantity }) => ({ variantId, quantity })),
  }))
export type DraftForm = z.input<typeof draftFormSchema>

export const blankDraft: DraftForm = {
  lines: [],
  customer: null,
  email: '',
  phone: '',
  address: toAddressForm(null),
  codes: '',
  shippingMethodId: null,
  paymentMethod: 'cod',
  note: '',
}
