import { z } from 'zod'

import { formatDay } from '../../lib/format'
import { m } from '../../lib/text'

export const dashboardRanges = [
  'today',
  '7d',
  '30d',
  '90d',
  'month',
  'last_month',
  'quarter',
  'last_quarter',
  'year',
] as const

export const dashboardComparisons = ['previous', 'year'] as const
export type DashboardComparison = (typeof dashboardComparisons)[number]

/** Which orders the numbers are about. Without `from` and `to`, they are those of `range`. */
export interface DashboardPeriod {
  range: (typeof dashboardRanges)[number]
  from?: string
  to?: string
  compare: DashboardComparison
  channelId?: number
}

/** The search params of a page about a period. Their defaults go to `stripSearchParams`. */
export const periodDefaults = { range: '30d', compare: 'previous' } as const
export const periodSearch = {
  range: z.enum(dashboardRanges).default(periodDefaults.range).catch(periodDefaults.range),
  /** The person's own days, instead of `range`. */
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  compare: z
    .enum(dashboardComparisons)
    .default(periodDefaults.compare)
    .catch(periodDefaults.compare),
  channelId: z.number().int().positive().optional().catch(undefined),
}

/** "28/11/2026 đến 27/12/2026" */
export const daysText = (from: string, to: string) =>
  from === to ? formatDay(from) : m.from_to({ from: formatDay(from), to: formatDay(to) })

export const dashboardMetrics = ['sales', 'profit', 'orders'] as const
export type DashboardMetric = (typeof dashboardMetrics)[number]

export const bestSellerOrders = ['sales', 'quantity', 'profit'] as const
export type BestSellerOrder = (typeof bestSellerOrders)[number]

/** `previous` stops at the same time of day as `current`: today until now against yesterday until now. */
const kpiSchema = z.object({ current: z.number(), previous: z.number() })
/** How many out of how many. */
const rateSchema = z.object({ count: kpiSchema, of: kpiSchema })
export type Rate = z.infer<typeof rateSchema>

export const dashboardSummarySchema = z.object({
  /** `YYYY-MM-DD`, both included. */
  from: z.string(),
  to: z.string(),
  previousFrom: z.string(),
  previousTo: z.string(),
  /** Net: products after discounts and returns, without shipping and tax. */
  sales: kpiSchema,
  orders: kpiSchema,
  /** Of the customers who ordered, those who had before. */
  returning: rateSchema,
  /** Of the orders that reached the customer, those they refused. */
  refused: rateSchema,
  /** Of the delivered orders, those with something sent back. */
  returned: rateSchema,
  /** Of the returned ones. */
  exchanged: rateSchema,
  /** Null without `costs.view`. Orders with an unknown cost aren't in it: `sales` is of those that are. */
  profit: kpiSchema.extend({ sales: z.number(), unknownCost: z.number() }).nullable(),
  /** goods - discounts - returns = net sales; + shipping + tax - adjustments = total. */
  breakdown: z.object({
    goods: z.number(),
    discounts: z.number(),
    returns: z.number(),
    shipping: z.number(),
    tax: z.number(),
    adjustments: z.number(),
    total: z.number(),
  }),
  /** An hour of a single day, a day, or a month of a long period. `date` and `until` are `YYYY-MM-DD`. */
  points: z
    .array(
      z.object({
        date: z.string(),
        until: z.string(),
        hour: z.number().nullable(),
        sales: z.number(),
        orders: z.number(),
        profit: z.number().nullable(),
        previousSales: z.number(),
        previousOrders: z.number(),
        previousProfit: z.number().nullable(),
      }),
    )
    .min(1),
  /** The top five by each of `bestSellerOrders`, together. */
  bestSellers: z.array(
    z.object({
      productId: z.number().int().nullable(),
      title: z.string(),
      imageId: z.string().nullable(),
      quantity: z.number(),
      sales: z.number(),
      /** Null if a cost is unknown, or for people who may not see costs. */
      profit: z.number().nullable(),
    }),
  ),
  /** All of them, also when the rest is of one. */
  channels: z.array(
    z.object({
      id: z.number().int().nullable(),
      name: z.string().nullable(),
      sales: z.number(),
      orders: z.number(),
    }),
  ),
})
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>

/** What's waiting right now. A part that the person may not see is null. */
export const dashboardTodoSchema = z.object({
  orders: z
    .object({
      toShip: z.number(),
      /** Those placed on `lateUntil` or earlier. */
      lateToShip: z.number(),
      lateUntil: z.string(),
      unpaid: z.number(),
      unpaidAmount: z.number(),
      deliveredUnpaid: z.number(),
      deliveredUnpaidAmount: z.number(),
      owed: z.number(),
      owedAmount: z.number(),
      openReturns: z.number(),
      refusedReturns: z.number(),
      /** Staff still have to approve or decline a return. */
      askedReturns: z.number(),
      /** Money that arrived by bank transfer, while nobody knows for which order. */
      unmatchedTransfers: z.number(),
      unmatchedAmount: z.number(),
      abandonedCarts: z.number(),
      abandonedAmount: z.number(),
    })
    .nullable(),
  stock: z
    .object({
      /** Gone, or will be within 14 days at the speed of the last 30. */
      low: z.number(),
      /** In stock, but nobody ordered any for 60 days. */
      idle: z.number(),
      idleValue: z.number().nullable(),
    })
    .nullable(),
  /** Of customers, that nobody has read yet. */
  reviews: z.number().nullable(),
})
export type DashboardTodo = z.infer<typeof dashboardTodoSchema>
