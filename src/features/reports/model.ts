import { z } from 'zod'

import { pageSchema } from '../../lib/api/types'

/** What a row of the sales report is. The first three are steps of time. */
export const salesUnits = ['day', 'week', 'month'] as const
export type SalesUnit = (typeof salesUnits)[number]
export const salesSubjects = [
  'product',
  'variant',
  'category',
  'channel',
  'city',
  'customer',
] as const
export const salesGroups = [...salesUnits, ...salesSubjects] as const
export type SalesGroup = (typeof salesGroups)[number]

export const isUnit = (by: SalesGroup): by is SalesUnit => salesUnits.some((unit) => unit === by)

/** Needs `costs.view`, like the numbers themselves. */
export const costSorts: ReadonlyArray<string> = ['cost', 'profit', 'margin']
export const salesSortKeys = [
  'sales',
  'name',
  'orders',
  'quantity',
  'returned',
  'goods',
  'discounts',
  'returns',
  'previousSales',
  'cost',
  'profit',
  'margin',
] as const
export type SalesSortKey = (typeof salesSortKeys)[number]

const numbers = {
  orders: z.number(),
  quantity: z.number(),
  /** Units that came back or were taken off an order. */
  returned: z.number(),
  goods: z.number(),
  discounts: z.number(),
  returns: z.number(),
  /** goods - discounts - returns, without tax and shipping. */
  sales: z.number(),
  previousSales: z.number(),
  /** Null without `costs.view`. Orders with an unknown cost are in neither, but in `unknownCost`. */
  cost: z.number().nullable(),
  profit: z.number().nullable(),
  unknownCost: z.number().nullable(),
}

const salesRowSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  variant: z.string().nullable(),
  sku: z.string().nullable(),
  /** `YYYY-MM-DD`, of a step of time. */
  from: z.string().nullable(),
  to: z.string().nullable(),
  productId: z.number().int().nullable(),
  variantId: z.number().int().nullable(),
  categoryId: z.number().int().nullable(),
  channelId: z.number().int().nullable(),
  customerId: z.number().int().nullable(),
  ...numbers,
})
export type SalesRow = z.infer<typeof salesRowSchema>

export const salesReportSchema = pageSchema(salesRowSchema).and(
  z.object({
    from: z.string(),
    to: z.string(),
    previousFrom: z.string(),
    previousTo: z.string(),
    totals: z.object(numbers),
  }),
)
export type SalesReport = z.infer<typeof salesReportSchema>

/** What is left of the sales after the cost, among the orders whose cost is known. */
export function margin({ cost, profit }: Pick<SalesRow, 'cost' | 'profit'>) {
  if (cost === null || profit === null || cost + profit <= 0) return null
  return profit / (cost + profit)
}
