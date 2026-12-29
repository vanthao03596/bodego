import { z } from 'zod'

import { formatCount } from '../../lib/format'
import { moneyText, requiredMoney } from '../../lib/money'
import { percentText } from '../../lib/numbers'
import { t } from '../../lib/text'

export const priceListSortKeys = ['name', 'adjustmentBps'] as const
export type PriceListSortKey = (typeof priceListSortKeys)[number]

export const priceListRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  /** Hundredths of a percent: -500 is 5% cheaper. */
  adjustmentBps: z.number().int(),
  priceCount: z.number().int(),
  audiences: z.array(z.object({ channel: z.string().nullable(), group: z.string().nullable() })),
})
export type PriceListRow = z.infer<typeof priceListRowSchema>

export function describeAdjustment(bps: number) {
  if (bps === 0) return t('Giá gốc')
  return `${bps < 0 ? t('Rẻ hơn') : t('Đắt hơn')} ${formatCount(Math.abs(bps) / 100)}%`
}

/** "VIP on Website". */
export function describeAudience({ channel, group }: PriceListRow['audiences'][number]) {
  if (group && channel) return t('{group} trên {channel}', { group, channel })
  if (channel) return t('Mọi khách trên {channel}', { channel })
  return group ?? t('Mọi khách')
}

export const priceListSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  adjustmentBps: z.number().int(),
  assignments: z.array(
    z.object({
      channelId: z.number().int().nullable(),
      groupId: z.number().int().nullable(),
      priority: z.number().int(),
    }),
  ),
  prices: z.array(
    z.object({
      variantId: z.number().int(),
      minQty: z.number().int(),
      price: z.number().int(),
      productTitle: z.string(),
      title: z.string(),
      basePrice: z.number().int(),
    }),
  ),
})
export type PriceList = z.infer<typeof priceListSchema>

/** "-12.5" to -1250. */
const percentField = z.string().transform((text, context) => {
  const clean = text.trim().replace(/%$/, '').replace(',', '.').replace('−', '-')
  const bps = Math.round(Number(clean) * 100)
  if (clean === '' || !/^[+-]?\d+(\.\d{1,2})?$/.test(clean)) {
    context.addIssue({ code: 'custom', message: t('Nhập phần trăm, ví dụ -10.') })
  } else if (bps < -10_000 || bps > 100_000) {
    context.addIssue({ code: 'custom', message: t('Nhập từ -100 đến 1.000.') })
  }
  return bps
})

const wholeField = (max: number) =>
  z.string().transform((text, context) => {
    const value = Number(text)
    if (text.trim() === '' || !Number.isInteger(value) || value < 1 || value > max) {
      context.addIssue({
        code: 'custom',
        message: t('Nhập từ 1 đến {max}.', { max: formatCount(max) }),
      })
    }
    return value
  })

/** A select's value: an ID, or empty for any. */
const idField = z.string().transform((text) => Number(text) || null)

/** The texts of one price. */
export const minQtyField = wholeField(1_000_000)

export const priceListFormSchema = z.object({
  name: z.string().trim().min(1, t('Nhập tên.')).max(200, t('Nhập tối đa 200 ký tự.')),
  adjustmentBps: percentField,
  assignments: z.array(
    z.object({ channelId: idField, groupId: idField, priority: wholeField(1000) }),
  ),
  prices: z
    .array(
      z
        .object({
          variantId: z.number(),
          minQty: minQtyField,
          price: requiredMoney,
          // Only for showing the row.
          productTitle: z.string(),
          title: z.string(),
          basePrice: z.number(),
        })
        .transform(({ variantId, minQty, price }) => ({ variantId, minQty, price })),
    )
    .superRefine((prices, context) => {
      const seen = new Set<string>()
      prices.forEach(({ variantId, minQty }, index) => {
        const key = `${variantId}-${minQty}`
        if (seen.has(key)) {
          context.addIssue({
            code: 'custom',
            path: [index, 'minQty'],
            message: t('Số lượng này đã có giá.'),
          })
        }
        seen.add(key)
      })
    }),
})
export type PriceListForm = z.input<typeof priceListFormSchema>
export type PriceListInput = z.output<typeof priceListFormSchema>

export const blankPriceList: PriceListForm = {
  name: '',
  adjustmentBps: '0',
  assignments: [],
  prices: [],
}

export function toPriceListForm(list: PriceList): PriceListForm {
  return {
    name: list.name,
    adjustmentBps: percentText(list.adjustmentBps),
    assignments: list.assignments.map(({ channelId, groupId, priority }) => ({
      channelId: String(channelId ?? ''),
      groupId: String(groupId ?? ''),
      priority: String(priority),
    })),
    prices: list.prices.map((price) => ({
      ...price,
      minQty: String(price.minQty),
      price: moneyText(price.price),
    })),
  }
}
