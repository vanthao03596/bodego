import { z } from 'zod'

import { lowerFirst } from '../../lib/format'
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
import { variantName } from '../products/model'
import { gateways } from './model'
import type { Order, Quote, SavedDraft } from './model'
import { languages, t } from '../../lib/text'

/**
 * Among a line's properties, the one that staff type here. Orders are stored
 * with this name, so it isn't translated; `propertyLabel` is what people see.
 */
const noteProperty = 'Note'
export const propertyLabel = (name: string) => (name === noteProperty ? t('Ghi chú') : name)

/** What a line of an order is called, with what the customer asked for. */
export function lineName(order: Order, lineId: number) {
  const line = order.lines.find(({ id }) => id === lineId)
  if (!line) return t('Sản phẩm // one')
  // Two of the same product can differ in what the customer asked for.
  const wishes = Object.entries(line.properties ?? {}).map(
    ([key, value]) => `${propertyLabel(key)}: ${String(value)}`,
  )
  return [variantName(line.title, line.variantTitle), ...wishes].join(', ')
}

const filled = <T extends object>(address: T) =>
  Object.values(address).some(Boolean) ? address : null

const draftFields = z
  .object({
    lines: z
      .array(
        z.object({
          variantId: z.number(),
          imageId: z.string().nullable(),
          label: z.string(),
          /** What the customer asked for, such as a name to engrave. */
          note: z.string().trim().max(500, t('Nhập tối đa 500 ký tự.')),
          /** Anything else a customer's cart says about it. */
          properties: z.record(z.string(), z.unknown()).nullable(),
          quantity: z.string().transform((text, context) => {
            const quantity = Number(text || NaN)
            if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) {
              context.addIssue({ code: 'custom', message: t('Nhập số lượng.') })
            }
            return quantity
          }),
        }),
      )
      .min(1, t('Thêm ít nhất một sản phẩm.')),
    customer: z.object({ id: z.number(), name: z.string() }).nullable(),
    email: z.union([z.literal(''), z.email(t('Nhập địa chỉ email hợp lệ.'))]),
    phone: phoneFormSchema,
    language: z.enum(languages),
    channelId: z.number().nullable(),
    pickupLocationId: z.number().nullable(),
    address: addressFormSchema,
    sameBilling: z.boolean(),
    billing: addressFormSchema,
    /** Separated by spaces. */
    codes: z.string(),
    shippingMethodId: z.number().nullable(),
    paymentMethod: z.enum(gateways),
    note: z.string().trim().max(1000, t('Nhập tối đa 1.000 ký tự.')),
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
    ? [t('địa chỉ giao hàng')]
    : missingFromAddress(address).map((part) => lowerFirst(partLabel(address.country, part)))

/** What the API would refuse to place the order without. */
export function missingFromDraft(draft: Draft, quote: Quote) {
  const delivered =
    draft.pickupLocationId === null && (quote.needsShipping || draft.shippingMethodId !== null)
  return [
    ...(draft.phone || draft.email ? [] : [t('số điện thoại hoặc email')]),
    ...(delivered ? missingAddress(draft.address) : []),
    ...(delivered && draft.shippingMethodId === null ? [t('phương thức vận chuyển')] : []),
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
  shippingMethodId: saved.shippingMethodId,
  // A customer may have chosen to pay online, which staff can't do for them.
  paymentMethod: gateways.find((gateway) => gateway === saved.paymentMethod) ?? 'cod',
  note: saved.note,
})
