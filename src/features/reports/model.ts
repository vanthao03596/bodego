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
  'staff',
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

/** What a row is about, in a report by product, day, province... */
const subjectSchema = z.object({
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
  /** Who made the orders in the panel. */
  staffId: z.number().int().nullable(),
})
export type Subject = z.infer<typeof subjectSchema>

const salesRowSchema = subjectSchema.extend(numbers)
export type SalesRow = z.infer<typeof salesRowSchema>

const days = { from: z.string(), to: z.string() }
const previousDays = { previousFrom: z.string(), previousTo: z.string() }

export const salesReportSchema = pageSchema(salesRowSchema).and(
  z.object({ ...days, ...previousDays, totals: z.object(numbers) }),
)
export type SalesReport = z.infer<typeof salesReportSchema>

/** What is left of the sales after the cost, among the orders whose cost is known. */
export function margin({ cost, profit }: Pick<SalesRow, 'cost' | 'profit'>) {
  if (cost === null || profit === null || cost + profit <= 0) return null
  return profit / (cost + profit)
}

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
  /** How the customer chose to pay. */
  gateway: z.string().nullable(),
  createdAt: z.string(),
  /** Since it was placed. */
  days: z.number(),
  fulfillmentStatus: z.string(),
  /** Null before anything ships. */
  deliveryStatus: z.string().nullable(),
  /** A parcel has arrived. */
  delivered: z.boolean(),
  deliveredAt: z.string().nullable(),
  total: z.number(),
  paid: z.number(),
  owed: z.number(),
  /** How much of that is for parcels that arrived. */
  arrivedOwed: z.number(),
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
  /** `closing` at what it cost when the period ended. Null without `costs.view`, like the number of items without a cost. */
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

export const returnSubjects = ['product', 'variant', 'category', 'city', 'channel'] as const
/** What a row of the report on returns is: also a step of time, or a reason. */
export const returnGroups = [...returnSubjects, ...salesUnits, 'reason'] as const
export const returnSortKeys = [
  'returned',
  'exchanged',
  'name',
  'orders',
  'cancelled',
  'refused',
  'cancelledGoods',
  'returnedGoods',
] as const
export type ReturnSortKey = (typeof returnSortKeys)[number]

const returnNumbers = {
  /** Also the cancelled ones, which the other reports leave out. */
  orders: z.number(),
  cancelled: z.number(),
  /** A parcel came to the customer, who took it or `refused` it. */
  reached: z.number(),
  refused: z.number(),
  delivered: z.number(),
  /** Of the delivered ones: something was sent back, for money or for other products. */
  returned: z.number(),
  /** Of the returned ones. */
  exchanged: z.number(),
  cancelledGoods: z.number(),
  returnedGoods: z.number(),
  /** Why customers send it back, most of the time. */
  reason: z.string().nullable(),
}
const returnRowSchema = subjectSchema.extend(returnNumbers)
export type ReturnRow = z.infer<typeof returnRowSchema>
export const returnReportSchema = pageSchema(returnRowSchema).and(
  z.object({ ...days, totals: z.object(returnNumbers) }),
)

const returnReasonSchema = z
  .object({
    kind: z.enum(['cancelled', 'refused', 'returned', 'exchanged']),
    reason: z.string(),
    orders: z.number(),
    /** Units. */
    quantity: z.number(),
    /** The units of all reasons of this kind. */
    of: z.number(),
  })
  .transform((row) => ({ ...row, id: `${row.kind} ${row.reason}` }))
export type ReturnReasonRow = z.infer<typeof returnReasonSchema>
export const returnReasonsSchema = pageSchema(returnReasonSchema).and(z.object(days))

export const discountSortKeys = [
  'sales',
  'title',
  'code',
  'orders',
  'products',
  'shipping',
  'amount',
] as const
export type DiscountSortKey = (typeof discountSortKeys)[number]

const discountNumbers = {
  orders: z.number(),
  products: z.number(),
  shipping: z.number(),
  /** products + shipping, as customers see it. */
  amount: z.number(),
  /** Of those orders, after discounts and returns. */
  sales: z.number(),
}
const discountRowSchema = z.object({
  id: z.string(),
  /** Null if it was deleted since. */
  discountId: z.number().int().nullable(),
  /** Of money off by hand, who took it off. */
  title: z.string(),
  code: z.string().nullable(),
  /** Customers don't enter a code. */
  automatic: z.boolean(),
  /** Not a discount of the shop: a staff member took money off orders that they entered. */
  manual: z.boolean(),
  ...discountNumbers,
})
export type DiscountRow = z.infer<typeof discountRowSchema>
export const discountReportSchema = pageSchema(discountRowSchema).and(
  z.object({
    ...days,
    /** Each order once, also if it's in two rows. */
    totals: z.object(discountNumbers),
    /** Also those without a discount. */
    allOrders: z.number(),
  }),
)

const buyerNumbers = {
  buyers: z.number(),
  /** Their first order is among these. */
  new: z.number(),
  /** They had ordered before. Someone can be in both. */
  returning: z.number(),
  firstOrders: z.number(),
  repeatOrders: z.number(),
  firstSales: z.number(),
  repeatSales: z.number(),
  /** Of customers who were deleted. */
  otherOrders: z.number(),
  sales: z.number(),
}
const buyerRowSchema = z.object({ id: z.string(), ...days, ...buyerNumbers })
export type BuyerRow = z.infer<typeof buyerRowSchema>
export const buyerReportSchema = pageSchema(buyerRowSchema).and(
  z.object({ ...days, totals: z.object(buyerNumbers) }),
)
