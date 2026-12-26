import { z } from 'zod'

export const dashboardRanges = ['7d', '30d', '90d'] as const
export type DashboardRange = (typeof dashboardRanges)[number]

export const rangeDays: Record<DashboardRange, number> = { '7d': 7, '30d': 30, '90d': 90 }

const kpiSchema = z.object({ current: z.number(), previous: z.number() })

export const dashboardSummarySchema = z.object({
  sales: kpiSchema,
  orders: kpiSchema,
  customers: kpiSchema,
  /** One point per day in the shop's time zone; `date` is `YYYY-MM-DD`. */
  daily: z.array(z.object({ date: z.string(), sales: z.number(), orders: z.number() })),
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
      quantity: z.number(),
      sales: z.number(),
    }),
  ),
})
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>
