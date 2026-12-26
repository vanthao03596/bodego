import { z } from 'zod'

import { addressFormSchema, toAddressForm } from '../customers/model'
import type { Draft } from './api'
import { variantName } from '../products/model'
import { gateways } from './model'
import type { SavedDraft } from './model'

/** Among a line's properties, the one that staff type here. */
const noteProperty = 'Note'

const filled = <T extends object>(address: T) =>
  Object.values(address).some(Boolean) ? address : null

/** The form for an order that staff enter, e.g. for a customer on the phone. */
export const draftFormSchema = z
  .object({
    lines: z
      .array(
        z.object({
          variantId: z.number(),
          label: z.string(),
          /** What the customer asked for, such as a name to engrave. */
          note: z.string().trim().max(500, 'Keep it under 500 characters.'),
          /** Anything else a customer's cart says about it. */
          properties: z.record(z.string(), z.unknown()).nullable(),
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
    channelId: z.number().nullable(),
    pickupLocationId: z.number().nullable(),
    address: addressFormSchema,
    sameBilling: z.boolean(),
    billing: addressFormSchema,
    /** Separated by spaces. */
    codes: z.string(),
    shippingMethodId: z.number().nullable(),
    paymentMethod: z.enum(gateways),
    note: z.string().trim().max(1000, 'Keep it under 1000 characters.'),
  })
  .transform(({ customer, address, sameBilling, billing, codes, lines, ...rest }): Draft => ({
    ...rest,
    customerId: customer?.id ?? null,
    address: filled(address),
    billingAddress: sameBilling ? null : filled(billing),
    codes: codes.split(/[\s,]+/).filter(Boolean),
    lines: lines.map(({ variantId, quantity, note, properties }) => ({
      variantId,
      quantity,
      ...((note || properties) && {
        properties: { ...properties, ...(note && { [noteProperty]: note }) },
      }),
    })),
  }))
export type DraftForm = z.input<typeof draftFormSchema>

export const blankDraft: DraftForm = {
  lines: [],
  customer: null,
  email: '',
  phone: '',
  channelId: null,
  pickupLocationId: null,
  address: toAddressForm(null),
  sameBilling: true,
  billing: toAddressForm(null),
  codes: '',
  shippingMethodId: null,
  paymentMethod: 'cod',
  note: '',
}

/** What was saved, back in the form. */
export const toDraftForm = (saved: SavedDraft): DraftForm => ({
  lines: saved.lines.map((line) => {
    const { [noteProperty]: note, ...properties } = line.properties ?? {}
    return {
      variantId: line.variantId,
      label: variantName(line.productTitle, line.variantTitle),
      quantity: String(line.quantity),
      note: typeof note === 'string' ? note : '',
      properties: Object.keys(properties).length > 0 ? properties : null,
    }
  }),
  customer: saved.customerId === null ? null : { id: saved.customerId, name: saved.customerName },
  email: saved.email,
  phone: saved.phone,
  channelId: saved.channelId,
  pickupLocationId: saved.pickupLocationId,
  address: toAddressForm(saved.address),
  sameBilling: saved.billingAddress === null,
  billing: toAddressForm(saved.billingAddress),
  codes: saved.codes.join(' '),
  shippingMethodId: saved.shippingMethodId,
  // A customer may have chosen to pay online, which staff can't do for them.
  paymentMethod: gateways.find((gateway) => gateway === saved.paymentMethod) ?? 'cod',
  note: saved.note,
})
