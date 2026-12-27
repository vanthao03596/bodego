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

const days = { from: z.string(), to: z.string() }
const previousDays = { previousFrom: z.string(), previousTo: z.string() }

/** What a row of the payment report is: a step of time, a way of paying or a single payment. */
export const paymentGroups = [...salesUnits, 'gateway', 'entry'] as const

const paymentNumbers = {
  /** How many times money moved, refunds included. */
  payments: z.number(),
  collected: z.number(),
  refunded: z.number(),
  net: z.number(),
  previousNet: z.number(),
  /** `net`, by the way of paying. */
  gateways: z.record(z.string(), z.number()),
}
const paymentRowSchema = z.object({
  id: z.string(),
  /** Of a step of time. */
  from: z.string().nullable(),
  to: z.string().nullable(),
  gateway: z.string().nullable(),
  ...paymentNumbers,
})
export type PaymentRow = z.infer<typeof paymentRowSchema>
export const paymentReportSchema = pageSchema(paymentRowSchema).and(
  z.object({ ...days, ...previousDays, totals: z.object(paymentNumbers) }),
)
export type PaymentReport = z.infer<typeof paymentReportSchema>

const paymentSchema = z.object({
  id: z.number().int(),
  at: z.string(),
  orderId: z.number().int(),
  /** Of the order. */
  number: z.string(),
  gateway: z.string(),
  reference: z.string().nullable(),
  /** Below zero for a refund. */
  amount: z.number(),
})
export type Payment = z.infer<typeof paymentSchema>
export const paymentListSchema = pageSchema(paymentSchema).and(
  z.object({ ...days, amount: z.number() }),
)

export const unpaidGroups = ['delivered', 'week', 'month'] as const

const unpaidSchema = z.object({
  id: z.number().int(),
  number: z.string(),
  /** Null for people who may not see orders. */
  customer: z.string().nullable(),
  channel: z.string().nullable(),
  /** How the customer said they would pay. */
  gateway: z.string().nullable(),
  createdAt: z.string(),
  /** Since it was placed. */
  days: z.number(),
  delivered: z.boolean(),
  deliveredAt: z.string().nullable(),
  total: z.number(),
  paid: z.number(),
  owed: z.number(),
})
export type Unpaid = z.infer<typeof unpaidSchema>
const owedSchema = z.object({ orders: z.number(), amount: z.number() })
export const unpaidReportSchema = pageSchema(unpaidSchema).and(
  z.object({
    groups: z.object({
      all: owedSchema,
      delivered: owedSchema,
      week: owedSchema,
      month: owedSchema,
    }),
  }),
)

export const taxGroups = ['month', 'day', 'entry'] as const

const taxNumbers = {
  /** After discounts. Everything but `adjustments` and `total` is without VAT. */
  goods: z.number(),
  shipping: z.number(),
  returns: z.number(),
  /** goods + shipping - returns */
  revenue: z.number(),
  tax: z.number(),
  /** Given back on top of the products. Below zero: fees the shop kept. */
  adjustments: z.number(),
  /** revenue + tax - adjustments */
  total: z.number(),
}
const taxTotalsSchema = z.object(taxNumbers)
export type TaxTotals = z.infer<typeof taxTotalsSchema>
const taxRowSchema = z.object({ id: z.string(), ...days, documents: z.number(), ...taxNumbers })
export type TaxRow = z.infer<typeof taxRowSchema>
export const taxReportSchema = pageSchema(taxRowSchema).and(
  z.object({ ...days, documents: z.number(), totals: taxTotalsSchema }),
)

const taxDocumentSchema = z.object({
  id: z.string(),
  /** `YYYY-MM-DD`, where the shop is. */
  date: z.string(),
  kind: z.enum(['shipment', 'return', 'adjustment']),
  /** Of the parcel, the return or the order. */
  number: z.string(),
  orderId: z.number().int(),
  ...taxNumbers,
})
export type TaxDocument = z.infer<typeof taxDocumentSchema>
export const taxDocumentsSchema = pageSchema(taxDocumentSchema).and(
  z.object({ ...days, totals: taxTotalsSchema }),
)

const stockNumbers = {
  opening: z.number(),
  in: z.number(),
  out: z.number(),
  /** opening + in - out */
  closing: z.number(),
  /** What `in` and `out` are: received + returned - shipped + transferred + adjusted. */
  received: z.number(),
  returned: z.number(),
  shipped: z.number(),
  transferred: z.number(),
  adjusted: z.number(),
  /** `closing` at today's cost. Null without `costs.view`, like the number of items without a cost. */
  value: z.number().nullable(),
  unknownCost: z.number().nullable(),
}
const stockRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  /** Null for a location. */
  variant: z.string().nullable(),
  sku: z.string().nullable(),
  ...stockNumbers,
})
export type StockRow = z.infer<typeof stockRowSchema>
export const stockReportSchema = pageSchema(stockRowSchema).and(
  z.object({ ...days, totals: z.object(stockNumbers) }),
)
export const stockSortKeys = [
  'name',
  'opening',
  'in',
  'out',
  'closing',
  'received',
  'returned',
  'shipped',
  'transferred',
  'adjusted',
  'value',
] as const
export type StockSortKey = (typeof stockSortKeys)[number]

export const stockHealthGroups = ['low', 'idle', 'all'] as const
export const stockHealthSortKeys = [
  'daysLeft',
  'name',
  'available',
  'sold',
  'incoming',
  'onHand',
  'lastSoldAt',
  'value',
] as const
export type StockHealthSortKey = (typeof stockHealthSortKeys)[number]

const stockHealthRowSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  variant: z.string(),
  sku: z.string(),
  available: z.number(),
  incoming: z.number(),
  onHand: z.number(),
  /** Ordered in the last 30 days. */
  sold: z.number(),
  /** Null if nothing sells. */
  daysLeft: z.number().nullable(),
  lastSoldAt: z.string().nullable(),
  /** Null without `costs.view`, and if the item has no cost. */
  value: z.number().nullable(),
})
export type StockHealthRow = z.infer<typeof stockHealthRowSchema>
const stockHealthGroupSchema = z.object({
  items: z.number(),
  value: z.number().nullable(),
  unknownCost: z.number().nullable(),
})
export const stockHealthSchema = pageSchema(stockHealthRowSchema).and(
  z.object({
    groups: z.object({
      low: stockHealthGroupSchema,
      idle: stockHealthGroupSchema,
      all: stockHealthGroupSchema,
    }),
  }),
)
