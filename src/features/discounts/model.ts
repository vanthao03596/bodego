import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import {
  formatMoney,
  moneyText,
  optionalMoney,
  optionalWhole,
  parseMoney,
  wholeText,
} from '../../lib/money'

export const discountKinds = [
  'amount_off_order',
  'amount_off_products',
  'buy_x_get_y',
  'free_shipping',
] as const
export type DiscountKind = (typeof discountKinds)[number]
export const discountKindLabels: Record<DiscountKind, string> = {
  amount_off_order: 'Amount off the order',
  amount_off_products: 'Amount off products',
  buy_x_get_y: 'Buy X, get Y',
  free_shipping: 'Free shipping',
}

export const discountMethods = ['code', 'automatic'] as const
export type DiscountMethod = (typeof discountMethods)[number]
export const discountMethodLabels: Record<DiscountMethod, string> = {
  code: 'With a code',
  automatic: 'Automatic',
}

export const valueTypes = ['percentage', 'fixed'] as const
export const valueTypeLabels = { percentage: 'Percentage', fixed: 'Amount' }

export const discountStatuses = ['active', 'scheduled', 'expired'] as const
export type DiscountStatus = (typeof discountStatuses)[number]
export const discountStatusLabels: Record<DiscountStatus, string> = {
  active: 'Active',
  scheduled: 'Scheduled',
  expired: 'Ended',
}
export const discountStatusTones: Record<DiscountStatus, BadgeTone> = {
  active: 'green',
  scheduled: 'blue',
  expired: 'gray',
}

export const discountSortKeys = ['startsAt', 'title', 'usedCount'] as const
export type DiscountSortKey = (typeof discountSortKeys)[number]

export const discountRowSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  method: z.enum(discountMethods),
  kind: z.enum(discountKinds),
  valueType: z.enum(valueTypes),
  value: z.number().int(),
  status: z.enum(discountStatuses),
  codeCount: z.number().int(),
  usedCount: z.number().int(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
})
export type DiscountRow = z.infer<typeof discountRowSchema>

/** "10% off the order". */
export function describeDiscount({
  kind,
  valueType,
  value,
}: Pick<DiscountRow, 'kind' | 'valueType' | 'value'>) {
  if (kind === 'free_shipping') return 'Free shipping'
  const amount = valueType === 'percentage' ? `${value / 100}%` : formatMoney(value)
  if (kind === 'buy_x_get_y') {
    return valueType === 'percentage' && value === 10_000
      ? 'Buy X, get Y free'
      : `Buy X, get ${amount} off Y`
  }
  return `${amount} off ${kind === 'amount_off_order' ? 'the order' : 'products'}`
}

export const targetSchema = z.object({
  type: z.enum(['product', 'variant', 'collection']),
  id: z.number().int(),
  label: z.string(),
})
export type Target = z.infer<typeof targetSchema>

export const discountSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  method: z.enum(discountMethods),
  kind: z.enum(discountKinds),
  valueType: z.enum(valueTypes),
  /** Hundredths of a percent, or an amount. */
  value: z.number().int(),
  perItem: z.boolean(),
  maxShippingPrice: z.number().int().nullable(),
  minSubtotal: z.number().int().nullable(),
  minQuantity: z.number().int().nullable(),
  buysQuantity: z.number().int().nullable(),
  getsQuantity: z.number().int().nullable(),
  usesPerOrder: z.number().int().nullable(),
  buysAll: z.boolean(),
  getsAll: z.boolean(),
  usageLimit: z.number().int().nullable(),
  oncePerCustomer: z.boolean(),
  combinesProduct: z.boolean(),
  combinesOrder: z.boolean(),
  combinesShipping: z.boolean(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  status: z.enum(discountStatuses),
  usedCount: z.number().int(),
  codes: z.array(z.string()),
  buys: z.array(targetSchema),
  gets: z.array(targetSchema),
  groupIds: z.array(z.number().int()),
})
export type Discount = z.infer<typeof discountSchema>

/** `<input type="datetime-local">` works in local time, without a zone. */
export function toLocalInput(iso: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export const discountFormSchema = z
  .object({
    title: z.string().trim().min(1, 'Enter a name.').max(200, 'Keep it under 200 characters.'),
    method: z.enum(discountMethods),
    kind: z.enum(discountKinds),
    valueType: z.enum(valueTypes),
    value: z.string(),
    perItem: z.boolean(),
    maxShippingPrice: optionalMoney,
    minSubtotal: optionalMoney,
    minQuantity: optionalWhole(),
    buysQuantity: optionalWhole(),
    getsQuantity: optionalWhole(),
    usesPerOrder: optionalWhole(),
    buysAll: z.boolean(),
    getsAll: z.boolean(),
    usageLimit: optionalWhole(),
    oncePerCustomer: z.boolean(),
    combinesProduct: z.boolean(),
    combinesOrder: z.boolean(),
    combinesShipping: z.boolean(),
    startsAt: z.string().min(1, 'Choose when it starts.'),
    endsAt: z.string(),
    /** One per line. */
    codes: z.string(),
    buys: z.array(targetSchema),
    gets: z.array(targetSchema),
    groupIds: z.array(z.number()),
  })
  .transform((form, context) => {
    const issue = (field: keyof typeof form, message: string) =>
      context.addIssue({ code: 'custom', path: [field], message })
    const { kind } = form
    const isBuy = kind === 'buy_x_get_y'
    const onProducts = isBuy || kind === 'amount_off_products'

    // Free shipping is 100% off the shipping price.
    let value = 10_000
    const valueType = kind === 'free_shipping' ? ('percentage' as const) : form.valueType
    if (kind !== 'free_shipping') {
      if (valueType === 'percentage') {
        value = form.value.trim() === '' ? NaN : Math.round(Number(form.value) * 100)
        if (!(value > 0 && value <= 10_000)) issue('value', 'Enter a percentage, 100 at most.')
      } else {
        value = parseMoney(form.value)
        if (!(value > 0)) issue('value', 'Enter an amount.')
      }
    }
    const codes = form.method === 'code' ? form.codes.split(/\s+/).filter(Boolean) : []
    if (form.method === 'code' && codes.length === 0) issue('codes', 'Add at least one code.')
    if (isBuy && form.buysQuantity === null) issue('buysQuantity', 'Enter how many.')
    if (isBuy && form.getsQuantity === null) issue('getsQuantity', 'Enter how many.')
    if (isBuy && !form.buysAll && form.buys.length === 0) issue('buys', 'Choose products.')
    if (onProducts && !form.getsAll && form.gets.length === 0) issue('gets', 'Choose products.')
    if (form.endsAt && form.endsAt <= form.startsAt) {
      issue('endsAt', 'The end must be after the start.')
    }

    // What belongs to another kind of discount is cleared, not sent along.
    return {
      ...form,
      value,
      valueType,
      codes,
      perItem: kind === 'amount_off_products' && valueType === 'fixed' && form.perItem,
      maxShippingPrice: kind === 'free_shipping' ? form.maxShippingPrice : null,
      minSubtotal: isBuy ? null : form.minSubtotal,
      minQuantity: isBuy ? null : form.minQuantity,
      buysQuantity: isBuy ? form.buysQuantity : null,
      getsQuantity: isBuy ? form.getsQuantity : null,
      usesPerOrder: isBuy ? form.usesPerOrder : null,
      buysAll: isBuy && form.buysAll,
      getsAll: onProducts ? form.getsAll : true,
      buys: isBuy && !form.buysAll ? form.buys : [],
      gets: onProducts && !form.getsAll ? form.gets : [],
      startsAt: form.startsAt && new Date(form.startsAt).toISOString(),
      endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
    }
  })
export type DiscountForm = z.input<typeof discountFormSchema>
export type DiscountInput = z.output<typeof discountFormSchema>

export const blankDiscount = (): DiscountForm => ({
  title: '',
  method: 'code',
  kind: 'amount_off_order',
  valueType: 'percentage',
  value: '',
  perItem: false,
  maxShippingPrice: '',
  minSubtotal: '',
  minQuantity: '',
  buysQuantity: '',
  getsQuantity: '',
  usesPerOrder: '',
  buysAll: false,
  getsAll: true,
  usageLimit: '',
  oncePerCustomer: false,
  combinesProduct: false,
  combinesOrder: false,
  combinesShipping: true,
  startsAt: toLocalInput(new Date().toISOString()),
  endsAt: '',
  codes: '',
  buys: [],
  gets: [],
  groupIds: [],
})

export const toDiscountForm = (discount: Discount): DiscountForm => ({
  title: discount.title,
  method: discount.method,
  kind: discount.kind,
  valueType: discount.valueType,
  value:
    discount.valueType === 'percentage' ? String(discount.value / 100) : moneyText(discount.value),
  perItem: discount.perItem,
  maxShippingPrice: moneyText(discount.maxShippingPrice),
  minSubtotal: moneyText(discount.minSubtotal),
  minQuantity: wholeText(discount.minQuantity),
  buysQuantity: wholeText(discount.buysQuantity),
  getsQuantity: wholeText(discount.getsQuantity),
  usesPerOrder: wholeText(discount.usesPerOrder),
  buysAll: discount.buysAll,
  getsAll: discount.getsAll,
  usageLimit: wholeText(discount.usageLimit),
  oncePerCustomer: discount.oncePerCustomer,
  combinesProduct: discount.combinesProduct,
  combinesOrder: discount.combinesOrder,
  combinesShipping: discount.combinesShipping,
  startsAt: toLocalInput(discount.startsAt),
  endsAt: toLocalInput(discount.endsAt),
  codes: discount.codes.join('\n'),
  buys: discount.buys,
  gets: discount.gets,
  groupIds: discount.groupIds,
})
