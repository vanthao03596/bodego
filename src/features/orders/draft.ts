import { z } from 'zod'

import { lowerFirst } from '../../lib/format'
import { wholeField } from '../../lib/money'
import { shopRegion } from '../../lib/region'
import { partLabel } from '../customers/address'
import {
  addressFormSchema,
  hiddenAddress,
  missingFromAddress,
  phoneFormSchema,
  toAddressForm,
  toPhoneForm,
} from '../customers/model'
import type { Draft } from './api'
import {
  discountValueProblem,
  discountValueText,
  parseDiscountValue,
  valueTypes,
} from '../discounts/model'
import { variantName } from '../products/model'
import { gateways } from './model'
import type { ManualDiscount, Order, Quote, SavedDraft } from './model'
import { languages, m } from '../../lib/text'
import type { Language } from '../../lib/text'

/**
 * Among a line's properties, the one that staff type here. Orders are stored
 * with this name, so it isn't translated; `propertyLabel` is what people see.
 */
const noteProperty = 'Note'
export const propertyLabel = (name: string, locale?: Language) =>
  name === noteProperty ? m.note({}, { locale }) : name

/** What a line of an order is called, with what the customer asked for. */
export function lineName(order: Order, lineId: number) {
  const line = order.lines.find(({ id }) => id === lineId)
  if (!line) return m.product()
  // Two of the same product can differ in what the customer asked for.
  const wishes = Object.entries(line.properties ?? {}).map(
    ([key, value]) => `${propertyLabel(key)}: ${String(value)}`,
  )
  return [variantName(line.title, line.variantTitle), ...wishes].join(', ')
}

const filled = <T extends object>(address: T) =>
  Object.values(address).some(Boolean) ? address : null

/** Nothing is taken off until there's an amount, or a reason that lacks one. */
const manualDiscountForm = z
  .object({
    type: z.enum(valueTypes),
    value: z.string(),
    reason: z.string().trim().max(200),
  })
  .transform((form, context): ManualDiscount | null => {
    if (form.value.trim() === '' && form.reason === '') return null
    const value = parseDiscountValue(form.type, form.value)
    if (Number.isNaN(value)) {
      const message = discountValueProblem(form.type)
      context.addIssue({ code: 'custom', path: ['value'], message })
    }
    return { ...form, value }
  })
  .nullable()
export type ManualDiscountForm = NonNullable<z.input<typeof manualDiscountForm>>

export const blankManualDiscount = (): ManualDiscountForm => ({
  type: 'fixed',
  value: '',
  reason: '',
})
const toManualDiscountForm = (saved: ManualDiscount | null): ManualDiscountForm | null =>
  saved && { ...saved, value: discountValueText(saved.type, saved.value) }

const draftFields = z
  .object({
    lines: z
      .array(
        z.object({
          variantId: z.number(),
          imageId: z.string().nullable(),
          label: z.string(),
          /** What the customer asked for, such as a name to engrave. */
          note: z.string().trim().max(500),
          /** Anything else a customer's cart says about it. */
          properties: z.record(z.string(), z.unknown()).nullable(),
          quantity: wholeField(1, 100_000, m.enter_quantity()),
          discount: manualDiscountForm,
        }),
      )
      .min(1, m.add_at_least_one_product()),
    customer: z.object({ id: z.number(), name: z.string() }).nullable(),
    email: z.union([z.literal(''), z.email()]),
    phone: phoneFormSchema,
    language: z.enum(languages),
    channelId: z.number().nullable(),
    pickupLocationId: z.number().nullable(),
    address: addressFormSchema,
    sameBilling: z.boolean(),
    billing: addressFormSchema,
    /** Separated by spaces. */
    codes: z.string(),
    /** Off the whole order. */
    discount: manualDiscountForm,
    shippingMethodId: z.number().nullable(),
    paymentMethod: z.enum(gateways),
    note: z.string().trim().max(1000),
  })
  .transform(({ customer, address, sameBilling, billing, codes, lines, ...rest }): Draft => ({
    ...rest,
    customerId: customer?.id ?? null,
    address: filled(address),
    billingAddress: sameBilling ? null : filled(billing),
    codes: codes.split(/[\s,]+/).filter(Boolean),
    lines: lines.map(({ variantId, quantity, discount, note, properties }) => ({
      variantId,
      quantity,
      discount,
      ...((note || properties) && {
        properties: { ...properties, ...(note && { [noteProperty]: note }) },
      }),
    })),
  }))
export type DraftForm = z.input<typeof draftFields>

/** The form for an order that staff enter, e.g. for a customer on the phone. */
export const draftFormSchema = z
  .custom<DraftForm>()
  .transform((form) => ({
    ...form,
    ...(form.pickupLocationId !== null && { address: hiddenAddress(form.address) }),
    ...(form.sameBilling && { billing: hiddenAddress(form.billing) }),
  }))
  .pipe(draftFields)

const missingAddress = (address: Draft['address']) =>
  address === null
    ? [m.orders_delivery_address_inline()]
    : missingFromAddress(address).map((part) => lowerFirst(partLabel(address.country, part)))

/** What the API would refuse to place the order without. */
export function missingFromDraft(draft: Draft, quote: Quote) {
  const delivered =
    draft.pickupLocationId === null && (quote.needsShipping || draft.shippingMethodId !== null)
  return [
    ...(draft.phone || draft.email ? [] : [m.orders_phone_number_or_email()]),
    ...(delivered ? missingAddress(draft.address) : []),
    ...(delivered && draft.shippingMethodId === null ? [m.orders_shipping_method_inline()] : []),
  ]
}

export const blankDraft = (): DraftForm => ({
  lines: [],
  customer: null,
  email: '',
  phone: '',
  language: shopRegion().region.language,
  channelId: null,
  pickupLocationId: null,
  address: toAddressForm(null),
  sameBilling: true,
  billing: toAddressForm(null),
  codes: '',
  discount: null,
  shippingMethodId: null,
  paymentMethod: 'cod',
  note: '',
})

/** What was saved, back in the form. */
export const toDraftForm = (saved: SavedDraft): DraftForm => ({
  lines: saved.lines.map((line) => {
    const { [noteProperty]: note, ...properties } = line.properties ?? {}
    return {
      variantId: line.variantId,
      imageId: line.imageId,
      label: variantName(line.productTitle, line.variantTitle),
      quantity: String(line.quantity),
      note: typeof note === 'string' ? note : '',
      properties: Object.keys(properties).length > 0 ? properties : null,
      discount: toManualDiscountForm(line.discount),
    }
  }),
  customer: saved.customerId === null ? null : { id: saved.customerId, name: saved.customerName },
  email: saved.email,
  phone: toPhoneForm(saved.phone),
  language: saved.language,
  channelId: saved.channelId,
  pickupLocationId: saved.pickupLocationId,
  address: toAddressForm(saved.address),
  sameBilling: saved.billingAddress === null,
  billing: toAddressForm(saved.billingAddress),
  codes: saved.codes.join(' '),
  discount: toManualDiscountForm(saved.discount),
  shippingMethodId: saved.shippingMethodId,
  // A customer may have chosen to pay online, which staff can't do for them.
  paymentMethod: gateways.find((gateway) => gateway === saved.paymentMethod) ?? 'cod',
  note: saved.note,
})
