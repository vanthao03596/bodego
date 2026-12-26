import { z } from 'zod'

export const dashboardRanges = ['today', '7d', '30d', '90d'] as const
export type DashboardRange = (typeof dashboardRanges)[number]

/** `previous` stops at the same time of day as `current`: today until now against yesterday until now. */
const kpiSchema = z.object({ current: z.number(), previous: z.number() })

export const dashboardSummarySchema = z.object({
  sales: kpiSchema,
  orders: kpiSchema,
  customers: kpiSchema,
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
  todo: z.object({
    toShip: z.number(),
    unpaid: z.number(),
    unpaidAmount: z.number(),
    owed: z.number(),
    owedAmount: z.number(),
    openReturns: z.number(),
    lowStock: z.number(),
  }),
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
