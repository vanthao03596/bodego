import { z } from 'zod'

export const dashboardRanges = ['today', '7d', '30d', '90d'] as const
export type DashboardRange = (typeof dashboardRanges)[number]

/** `previous` stops at the same time of day as `current`: today until now against yesterday until now. */
const kpiSchema = z.object({ current: z.number(), previous: z.number() })

export const dashboardSummarySchema = z.object({
  /** Net: products after discounts and returns, without shipping and tax. */
  sales: kpiSchema,
  orders: kpiSchema,
  customers: kpiSchema,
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
  /** One per day in the shop's time zone, or one per hour of today. `date` is `YYYY-MM-DD`. */
  points: z
    .array(
      z.object({
        date: z.string(),
        hour: z.number().nullable(),
        sales: z.number(),
        orders: z.number(),
        previousSales: z.number(),
      }),
    )
    .min(1),
  bestSellers: z.array(
    z.object({
      productId: z.number().int().nullable(),
      title: z.string(),
      imageId: z.string().nullable(),
      quantity: z.number(),
      sales: z.number(),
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
      abandonedCarts: z.number(),
      abandonedAmount: z.number(),
    })
    .nullable(),
  lowStock: z.number().nullable(),
})
export type DashboardTodo = z.infer<typeof dashboardTodoSchema>
