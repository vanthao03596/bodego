import { z } from 'zod'

import { formatCount } from '../../lib/format'
import { moneyText, requiredMoney, wholeField } from '../../lib/money'
import { numberOf, percentText } from '../../lib/numbers'
import { m } from '../../lib/text'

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
  if (bps === 0) return m.price_lists_original_price()
  return `${bps < 0 ? m.price_lists_cheaper() : m.price_lists_more_expensive()} ${formatCount(Math.abs(bps) / 100)}%`
}

/** "VIP on Website". */
export function describeAudience({ channel, group }: PriceListRow['audiences'][number]) {
  if (group && channel) return m.price_lists_group_on_channel({ group, channel })
  if (channel) return m.price_lists_all_customers_on({ channel })
  return group ?? m.price_lists_all_customers()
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

/** "-12,5" to -1250. */
const percentField = z.string().transform((text, context) => {
  const bps = Math.round((numberOf('percent', text) ?? NaN) * 100)
  if (Number.isNaN(bps)) {
    context.addIssue({ code: 'custom', message: m.price_lists_enter_percentage_such_as_10() })
  } else if (bps < -10_000 || bps > 100_000) {
    context.addIssue({ code: 'custom', message: m.price_lists_enter_100_to_1000() })
  }
  return bps
})

/** A select's value: an ID, or empty for any. */
const idField = z.string().transform((text) => Number(text) || null)

export const minQtyField = wholeField(1, 1_000_000)

export const priceListFormSchema = z.object({
  name: z.string().trim().min(1, m.enter_name()).max(200, m.enter_up_to_200_characters()),
  adjustmentBps: percentField,
  assignments: z.array(
    z.object({ channelId: idField, groupId: idField, priority: wholeField(1, 1000) }),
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
            message: m.price_lists_this_quantity_already_has_price(),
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
