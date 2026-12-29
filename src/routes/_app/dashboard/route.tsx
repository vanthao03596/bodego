import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnChart } from '../../../components/column-chart'
import { SegmentLink, SegmentedControl } from '../../../components/links'
import { Card, CardHeader, PageHeader, Skeleton } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { dashboardQueries } from '../../../features/dashboard/api'
import {
  bestSellerOrders,
  dashboardMetrics,
  daysText,
  periodDefaults,
  periodSearch,
} from '../../../features/dashboard/model'
import type { DashboardMetric, DashboardSummary } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { LatestOrders } from '../../../features/orders/latest-orders'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import {
  counted,
  formatCount,
  formatCountCompact,
  formatDayLong,
  formatDayShort,
  formatMonth,
  formatPoints,
  formatShare,
} from '../../../lib/format'
import { formatMoney, formatMoneyCompact } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsRefreshing } from '../../../lib/use-is-refreshing'
import { cn } from '../../../lib/utils'
import { Attention } from './-components/attention'
import { BestSellers, bestSellerLabels } from './-components/best-sellers'
import { Breakdown } from './-components/breakdown'
import { Channels } from './-components/channels'
import { StatTile } from './-components/stat-tile'
import { Todo } from './-components/todo'
import { m } from '../../../lib/text'

const searchDefaults = {
  ...periodDefaults,
  chart: 'sales',
  best: 'sales',
} as const

const dashboardSearchSchema = z.object({
  ...periodSearch,
  /** What the chart shows. */
  chart: z.enum(dashboardMetrics).default('sales').catch('sales'),
  /** What makes a product a best seller. */
  best: z.enum(bestSellerOrders).default('sales').catch('sales'),
})

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: dashboardSearchSchema,
  search: { middlewares: [stripSearchParams(searchDefaults)] },
  loaderDeps: ({ search: { range, from, to, compare, channelId } }) => ({
    period: { range, from, to, compare, channelId },
  }),
  context: ({ deps: { period } }) => ({
    summaryQueryOptions: dashboardQueries.summary(period),
  }),
  loader: async ({ context: { queryClient, summaryQueryOptions, auth } }) => {
    const reports = allows(auth.getUser(), 'reports.view')
    if (reports) deferQuery(queryClient, allChannelsQuery)
    await Promise.all([
      loadQuery(queryClient, dashboardQueries.todo),
      reports && loadQuery(queryClient, summaryQueryOptions),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(m.overview()) }] }),
  pendingComponent: DashboardPending,
  component: DashboardPage,
})

function DashboardPage() {
  const { data: todo } = useSuspenseQuery(dashboardQueries.todo)
  const can = usePermissions()
  return (
    <div className="space-y-page">
      <PageHeader title={m.overview()} />
      <Todo todo={todo} />
      {can('reports.view') ? <Sales /> : can('orders.view') && <LatestOrders count={10} />}
    </div>
  )
}

/** The orders that the numbers for these days count. */
function useOrdersBetween() {
  const { channelId } = Route.useSearch()
  const can = usePermissions()
  return (from: string, to: string, delivery?: 'refused') =>
    can('orders.view')
      ? ({ to: '/orders', search: { from, to, state: 'valid', channelId, delivery } } as const)
      : undefined
}

function Sales() {
  const { summaryQueryOptions } = Route.useRouteContext()
  const { data: summary } = useSuspenseQuery(summaryQueryOptions)
  const { data: todo } = useSuspenseQuery(dashboardQueries.todo)
  const { chart, best, channelId } = Route.useSearch()
  const can = usePermissions()
  const refreshing = useIsRefreshing()
  const ordersBetween = useOrdersBetween()
  const { from, to, previousFrom, previousTo, profit, channels } = summary

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{m.dashboard_how_sales_are_going()}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {m.compared_with({
              days: daysText(from, to),
              before: daysText(previousFrom, previousTo),
            })}
          </p>
        </div>
        <PeriodPicker shown={summary} />
      </div>

      <div className={cn('space-y-page transition-opacity', refreshing && 'opacity-60')}>
        <KpiGrid summary={summary} />
        <div className="grid items-start gap-page xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-page">
            {/* Someone's link can ask for a profit that this person may not see. */}
            <SalesChart
              summary={summary}
              metric={chart === 'profit' && !profit ? 'sales' : chart}
            />
            <div className="grid items-start gap-page md:grid-cols-2 md:*:only:col-span-2">
              {(channels.length > 1 || channelId !== undefined) && (
                <Card>
                  <CardHeader title={m.dashboard_by_sales_channel()} />
                  <Channels channels={channels} />
                </Card>
              )}
              <Card>
                <CardHeader title={m.dashboard_keep_eye_on()} />
                <Attention
                  summary={summary}
                  stock={todo.stock}
                  refusedLink={ordersBetween(from, to, 'refused')}
                />
              </Card>
            </div>
            {can('orders.view') && <LatestOrders channelId={channelId} count={5} />}
          </div>
          <div className="min-w-0 space-y-page">
            <Card>
              <CardHeader title={m.dashboard_what_sales_are_made_of()} />
              <Breakdown summary={summary} />
            </Card>
            <Card>
              <CardHeader
                title={m.dashboard_best_sellers()}
                actions={
                  <SegmentedControl label={m.dashboard_sort_by()}>
                    {bestSellerOrders.map(
                      (by) =>
                        (by !== 'profit' || profit) && (
                          <SegmentLink
                            key={by}
                            from={Route.fullPath}
                            search={(prev) => ({ ...prev, best: by })}
                            activeOptions={{ exact: true }}
                            resetScroll={false}
                          >
                            {bestSellerLabels[by]}
                          </SegmentLink>
                        ),
                    )}
                  </SegmentedControl>
                }
              />
              <BestSellers
                products={summary.bestSellers}
                by={best === 'profit' && !profit ? 'sales' : best}
              />
            </Card>
          </div>
        </div>
      </div>
    </>
  )
}

const metrics: Record<
  DashboardMetric,
  { label: string; title: string; format: (n: number) => string; tick: (n: number) => string }
> = {
  sales: {
    label: m.dashboard_sales(),
    title: m.net_sales(),
    format: formatMoney,
    tick: formatMoneyCompact,
  },
  profit: {
    label: m.gross_profit(),
    title: m.gross_profit(),
    format: formatMoney,
    tick: formatMoneyCompact,
  },
  orders: {
    label: m.dashboard_orders(),
    title: m.dashboard_orders(),
    format: formatCount,
    tick: formatCountCompact,
  },
}

type Point = DashboardSummary['points'][number]

/** How the chart calls a step: an hour, a day, a month or a part of one. */
function pointNames({ date, until, hour }: Point) {
  if (hour !== null)
    return { label: m.dashboard_00_to_00({ from: hour, to: hour + 1 }), axisLabel: `${hour}h` }
  if (date === until) return { label: formatDayLong(date), axisLabel: formatDayShort(date) }
  return { label: daysText(date, until), axisLabel: formatMonth(date) }
}

function SalesChart({ summary, metric }: { summary: DashboardSummary; metric: DashboardMetric }) {
  const { compare } = Route.useSearch()
  const ordersBetween = useOrdersBetween()
  const { points, profit } = summary
  const { title, format, tick } = metrics[metric]
  const unit =
    points[0].hour !== null
      ? m.dashboard_hour()
      : points.some(({ date, until }) => date !== until)
        ? m.month()
        : m.day()
  const chartTitle = m.dashboard_title_by_unit({ title, unit: unit.toLowerCase() })
  return (
    <Card>
      <CardHeader
        title={chartTitle}
        actions={
          <SegmentedControl label={m.dashboard_chart()}>
            {dashboardMetrics.map(
              (one) =>
                (one !== 'profit' || profit) && (
                  <SegmentLink
                    key={one}
                    from={Route.fullPath}
                    search={(prev) => ({ ...prev, chart: one })}
                    activeOptions={{ exact: true }}
                    resetScroll={false}
                  >
                    {metrics[one].label}
                  </SegmentLink>
                ),
            )}
          </SegmentedControl>
        }
      />
      <ColumnChart
        title={chartTitle}
        series={{
          value: m.this_period(),
          previous: compare === 'year' ? m.last_year() : m.previous_period(),
        }}
        pointLabel={unit}
        data={points.map((point) => {
          const { label, axisLabel } = pointNames(point)
          const previous = {
            sales: point.previousSales,
            profit: point.previousProfit,
            orders: point.previousOrders,
          }
          return {
            key: `${point.date} ${point.hour}`,
            label:
              metric === 'orders'
                ? label
                : m.name_count_orders({ name: label, count: counted(point.orders) }),
            axisLabel,
            value: point[metric] ?? 0,
            previous: previous[metric] ?? 0,
            link: ordersBetween(point.date, point.until),
          }
        })}
        formatValue={format}
        formatTick={tick}
      />
    </Card>
  )
}

function KpiGrid({ summary }: { summary: DashboardSummary }) {
  const { compare } = Route.useSearch()
  const ordersBetween = useOrdersBetween()
  const comparison =
    compare === 'year'
      ? m.dashboard_compared_with_last_year_inline()
      : m.dashboard_compared_with_period_before_inline()
  const { sales, orders, returning, profit, from, to } = summary
  const average = (period: 'current' | 'previous') =>
    orders[period] === 0 ? 0 : Math.round(sales[period] / orders[period])
  const averages = { current: average('current'), previous: average('previous') }
  const share = (period: 'current' | 'previous') =>
    returning.of[period] === 0 ? 0 : returning.count[period] / returning.of[period]
  const shares = { current: share('current'), previous: share('previous') }
  const link = ordersBetween(from, to)
  return (
    <dl
      className={cn(
        'grid grid-cols-2 gap-3 sm:gap-4',
        // Five in two columns: the first gets a row of its own.
        profit
          ? 'max-xl:*:first:col-span-2 xl:grid-cols-5 xl:[--stat-size:1.5rem]'
          : 'xl:grid-cols-4',
      )}
    >
      <StatTile
        label={m.net_sales()}
        value={formatMoney(sales.current)}
        change={sales}
        comparison={comparison}
        link={link}
      />
      {profit && (
        <StatTile
          label={m.gross_profit()}
          value={formatMoney(profit.current)}
          change={profit}
          comparison={comparison}
        />
      )}
      <StatTile
        label={m.orders()}
        value={formatCount(orders.current)}
        change={orders}
        comparison={comparison}
        link={link}
      />
      <StatTile
        label={m.dashboard_average_order_value()}
        value={formatMoney(averages.current)}
        change={averages}
        comparison={comparison}
      />
      <StatTile
        label={m.dashboard_returning_customers()}
        value={returning.of.current === 0 ? '–' : formatShare(shares.current)}
        hint={m.dashboard_of_customers({
          count: counted(returning.count.current),
          total: counted(returning.of.current),
        })}
        // Without customers on either side there's no share to compare.
        change={returning.of.current > 0 && returning.of.previous > 0 ? shares : undefined}
        formatChange={formatPoints}
        comparison={comparison}
      />
    </dl>
  )
}

function DashboardPending() {
  return (
    <div className="space-y-page" role="status" aria-label={m.dashboard_loading_overview()}>
      <Skeleton className="h-8 w-40" />
      <Card className="p-card">
        <Skeleton className="h-52 w-full lg:h-24" />
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <Card
            key={index}
            className="space-y-3 px-4 py-3 max-xl:first:col-span-2 sm:px-card sm:py-4"
          >
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-4 w-36" />
          </Card>
        ))}
      </div>
      <Card className="p-card">
        <Skeleton className="h-64 w-full" />
      </Card>
    </div>
  )
}
