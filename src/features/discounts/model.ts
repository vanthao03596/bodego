import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { dateText } from '../../lib/date-text'
import { formatCount, fromLocalInput, toLocalInput } from '../../lib/format'
import {
  formatMoney,
  amountProblem,
  moneyText,
  optionalMoney,
  optionalWhole,
  parseMoney,
  wholeText,
} from '../../lib/money'
import { percentText } from '../../lib/numbers'
import { t } from '../../lib/text'

export const discountKinds = [
  'amount_off_order',
  'amount_off_products',
  'buy_x_get_y',
  'free_shipping',
] as const
export type DiscountKind = (typeof discountKinds)[number]
export const discountKindLabels: Record<DiscountKind, string> = {
  amount_off_order: t('Giảm giá đơn hàng'),
  amount_off_products: t('Giảm giá sản phẩm'),
  buy_x_get_y: t('Mua X tặng Y'),
  free_shipping: t('Miễn phí vận chuyển'),
}

export const discountMethods = ['code', 'automatic'] as const
export type DiscountMethod = (typeof discountMethods)[number]
export const discountMethodLabels: Record<DiscountMethod, string> = {
  code: t('Nhập mã'),
  automatic: t('Tự động'),
}

export const valueTypes = ['percentage', 'fixed'] as const
export const valueTypeLabels = { percentage: t('Phần trăm'), fixed: t('Số tiền') }

export const discountStatuses = ['active', 'scheduled', 'expired'] as const
export type DiscountStatus = (typeof discountStatuses)[number]
export const discountStatusLabels: Record<DiscountStatus, string> = {
  active: t('Đang chạy'),
  scheduled: t('Sắp chạy'),
  expired: t('Đã kết thúc'),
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

/** "Giảm 10% cho đơn hàng". */
export function describeDiscount({
  kind,
  valueType,
  value,
}: Pick<DiscountRow, 'kind' | 'valueType' | 'value'>) {
  if (kind === 'free_shipping') return t('Miễn phí vận chuyển')
  const amount = valueType === 'percentage' ? `${formatCount(value / 100)}%` : formatMoney(value)
  if (kind === 'buy_x_get_y') {
    return valueType === 'percentage' && value === 10_000
      ? t('Mua X tặng Y miễn phí')
      : t('Mua X, giảm {amount} cho Y', { amount })
  }
  return kind === 'amount_off_order'
    ? t('Giảm {amount} cho đơn hàng', { amount })
    : t('Giảm {amount} cho sản phẩm', { amount })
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

/** The calendar's "23:59" means until the end of that day, its last minute included. */
const endOf = (text: string) =>
  new Date(fromLocalInput(text).getTime() + (text.endsWith('T23:59') ? 59_999 : 0))

export const discountFormSchema = z
  .object({
    title: z.string().trim().min(1, t('Nhập tên.')).max(200, t('Nhập tối đa 200 ký tự.')),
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
    startsAt: dateText().min(1, t('Chọn thời điểm bắt đầu.')),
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
      if (valueType === 'percentage') {
        value =
          form.value.trim() === '' ? NaN : Math.round(Number(form.value.replace(',', '.')) * 100)
        if (!(value > 0 && value <= 10_000)) issue('value', t('Nhập phần trăm, tối đa 100.'))
      } else {
        value = parseMoney(form.value)
        if (!(value > 0)) issue('value', amountProblem())
      }
    }
    const codes =
      form.method === 'code'
        ? form.codes
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
        : []
    const spaced = codes.find((code) => /\s/.test(code))
    if (form.method === 'code' && codes.length === 0) issue('codes', t('Thêm ít nhất một mã.'))
    if (spaced !== undefined) {
      issue(
        'codes',
        t('Mã không được có khoảng trắng: "{code}". Viết mỗi mã trên một dòng.', { code: spaced }),
      )
    }
    if (isBuy && form.buysQuantity === null) issue('buysQuantity', t('Nhập số lượng.'))
    if (isBuy && form.getsQuantity === null) issue('getsQuantity', t('Nhập số lượng.'))
    if (isBuy && !form.buysAll && form.buys.length === 0) issue('buys', t('Chọn sản phẩm.'))
    if (onProducts && !form.getsAll && form.gets.length === 0) issue('gets', t('Chọn sản phẩm.'))
    if (form.endsAt && form.endsAt <= form.startsAt) {
      issue('endsAt', t('Thời điểm kết thúc phải sau thời điểm bắt đầu.'))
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
    discount.valueType === 'percentage' ? percentText(discount.value) : moneyText(discount.value),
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
