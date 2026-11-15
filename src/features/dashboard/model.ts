import { z } from 'zod'

export const dashboardRanges = ['7d', '30d', '90d'] as const
export type DashboardRange = (typeof dashboardRanges)[number]

export const rangeDays: Record<DashboardRange, number> = { '7d': 7, '30d': 30, '90d': 90 }

const kpiSchema = z.object({ current: z.number(), previous: z.number() })
export type Kpi = z.infer<typeof kpiSchema>

export const dashboardSummarySchema = z.object({
  kpis: z.object({
    totalUsers: kpiSchema,
    newUsers: kpiSchema,
    activeUsers: kpiSchema,
  }),
  /** One point per local calendar day; `date` is `YYYY-MM-DD`. */
  daily: z.array(z.object({ date: z.string(), newUsers: z.number() })),
})
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>
