import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { dateText } from '../../lib/date-text'
import { fromLocalInput, toLocalInput } from '../../lib/format'
import {
  formatMoney,
  amountProblem,
  moneyText,
  optionalMoney,
  optionalWhole,
  parseMoney,
  wholeText,
} from '../../lib/money'
import { numberOf, percentText } from '../../lib/numbers'
import { m } from '../../lib/text'

export const discountKinds = [
  'amount_off_order',
  'amount_off_products',
  'buy_x_get_y',
  'free_shipping',
] as const
export type DiscountKind = (typeof discountKinds)[number]
export const discountKindLabels: Record<DiscountKind, string> = {
  amount_off_order: m.discounts_amount_off_orders(),
  amount_off_products: m.discounts_amount_off_products(),
  buy_x_get_y: m.discounts_buy_x_get_y(),
  free_shipping: m.discounts_free_shipping(),
}

export const discountMethods = ['code', 'automatic'] as const
export type DiscountMethod = (typeof discountMethods)[number]
export const discountMethodLabels: Record<DiscountMethod, string> = {
  code: m.discounts_code(),
  automatic: m.automatic(),
}

export const valueTypes = ['percentage', 'fixed'] as const
export const valueTypeLabels = { percentage: m.discounts_percentage(), fixed: m.amount() }

export type ValueType = (typeof valueTypes)[number]

/** What's typed for a percentage, in hundredths, or an amount. NaN when it can't be taken off. */
export function parseDiscountValue(type: ValueType, text: string) {
  const value =
    type === 'percentage' ? Math.round((numberOf('percent', text) ?? NaN) * 100) : parseMoney(text)
  return value > 0 && (type === 'fixed' || value <= 10_000) ? value : NaN
}
export const discountValueProblem = (type: ValueType) =>
  type === 'percentage' ? m.discounts_enter_percentage_up_to_100() : amountProblem()
/** And back. */
export const discountValueText = (type: ValueType, value: number) =>
  type === 'percentage' ? percentText(value) : moneyText(value)

export const discountStatuses = ['active', 'scheduled', 'expired'] as const
export type DiscountStatus = (typeof discountStatuses)[number]
export const discountStatusLabels: Record<DiscountStatus, string> = {
  active: m.discounts_running(),
  scheduled: m.discounts_scheduled(),
  expired: m.discounts_ended(),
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
  maxDiscount: z.number().int().nullable(),
  status: z.enum(discountStatuses),
  usedCount: z.number().int(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
})
export type DiscountRow = z.infer<typeof discountRowSchema>

type Described = Pick<DiscountRow, 'kind' | 'valueType' | 'value' | 'maxDiscount'>

/** "Giảm 20% cho đơn hàng, tối đa 100.000 ₫". */
export function describeDiscount(discount: Described) {
  const text = describeValue(discount)
  return discount.maxDiscount === null
    ? text
    : m.discounts_up_to({ discount: text, amount: formatMoney(discount.maxDiscount) })
}

function describeValue({ kind, valueType, value }: Described) {
  if (kind === 'free_shipping') return m.discounts_free_shipping()
  const amount = valueType === 'percentage' ? `${percentText(value)}%` : formatMoney(value)
  if (kind === 'buy_x_get_y') {
    return valueType === 'percentage' && value === 10_000
      ? m.discounts_buy_x_get_y_free()
      : m.discounts_buy_x_get_off_y({ amount })
  }
  return kind === 'amount_off_order'
    ? m.discounts_off_orders({ amount })
    : m.discounts_off_products({ amount })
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
  /** The most that a percentage takes off one order. */
  maxDiscount: z.number().int().nullable(),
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

/** The calendar's "23:59" means until the end of that day, its last minute included. */
const endOf = (text: string) =>
  new Date(fromLocalInput(text).getTime() + (text.endsWith('T23:59') ? 59_999 : 0))

/** Whether the discount can have a most that it takes off. An amount is the most already. */
export const canCap = ({ kind, valueType }: Pick<Discount, 'kind' | 'valueType'>) =>
  valueType === 'percentage' && kind !== 'free_shipping'

export const discountFormSchema = z
  .object({
    title: z.string().trim().min(1, m.enter_name()).max(200),
    method: z.enum(discountMethods),
    kind: z.enum(discountKinds),
    valueType: z.enum(valueTypes),
    value: z.string(),
    perItem: z.boolean(),
    maxDiscount: z.string(),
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
    startsAt: dateText().min(1, m.discounts_choose_when_it_starts()),
    endsAt: dateText(),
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
      value = parseDiscountValue(valueType, form.value)
      if (Number.isNaN(value)) issue('value', discountValueProblem(valueType))
    }
    let maxDiscount: number | null = null
    if (canCap(form) && form.maxDiscount.trim() !== '') {
      maxDiscount = parseMoney(form.maxDiscount)
      if (!(maxDiscount > 0)) issue('maxDiscount', amountProblem())
    }
    const codes =
      form.method === 'code'
        ? form.codes
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
        : []
    const spaced = codes.find((code) => /\s/.test(code))
    if (form.method === 'code' && codes.length === 0)
      issue('codes', m.discounts_add_at_least_one_code())
    if (spaced !== undefined) {
      issue('codes', m.discounts_code_has_spaces({ code: spaced }))
    }
    if (isBuy && form.buysQuantity === null) issue('buysQuantity', m.enter_quantity())
    if (isBuy && form.getsQuantity === null) issue('getsQuantity', m.enter_quantity())
    if (isBuy && !form.buysAll && form.buys.length === 0)
      issue('buys', m.discounts_choose_products())
    if (onProducts && !form.getsAll && form.gets.length === 0)
      issue('gets', m.discounts_choose_products())
    if (form.endsAt && form.endsAt <= form.startsAt) {
      issue('endsAt', m.discounts_it_has_to_end())
    }

    // What belongs to another kind of discount is cleared, not sent along.
    return {
      ...form,
      value,
      valueType,
      codes,
      perItem: kind === 'amount_off_products' && valueType === 'fixed' && form.perItem,
      maxDiscount,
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
      startsAt: form.startsAt && fromLocalInput(form.startsAt).toISOString(),
      endsAt: form.endsAt ? endOf(form.endsAt).toISOString() : null,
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
  maxDiscount: '',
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
  value: discountValueText(discount.valueType, discount.value),
  perItem: discount.perItem,
  maxDiscount: moneyText(discount.maxDiscount),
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
