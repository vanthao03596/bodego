import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { SegmentLink, SegmentedControl } from '../../../components/links'
import { Card, CardHeader, PageHeader, Skeleton } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { dashboardQueries } from '../../../features/dashboard/api'
import {
  bestSellerOrders,
  dashboardComparisons,
  dashboardMetrics,
  dashboardRanges,
} from '../../../features/dashboard/model'
import type { DashboardMetric, DashboardSummary } from '../../../features/dashboard/model'
import { LatestOrders } from '../../../features/orders/latest-orders'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import {
  formatCount,
  formatCountCompact,
  formatDay,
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
import { ColumnChart } from './-components/column-chart'
import { PeriodPicker } from './-components/period-picker'
import { StatTile } from './-components/stat-tile'
import { Todo } from './-components/todo'

const searchDefaults = {
  range: '30d',
  compare: 'previous',
  chart: 'sales',
  best: 'sales',
} as const

const dashboardSearchSchema = z.object({
  range: z
    .enum(dashboardRanges)
    .exclude(['custom'])
    .default(searchDefaults.range)
    .catch(searchDefaults.range),
  /** The person's own days, instead of `range`. */
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  compare: z.enum(dashboardComparisons).default('previous').catch('previous'),
  channelId: z.number().int().positive().optional().catch(undefined),
  /** What the chart shows. */
  chart: z.enum(dashboardMetrics).default('sales').catch('sales'),
  /** What makes a product a best seller. */
  best: z.enum(bestSellerOrders).default('sales').catch('sales'),
})

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: dashboardSearchSchema,
  // Default values stay out of the URL, so `/dashboard` and `/dashboard?range=30d` are one link.
  search: { middlewares: [stripSearchParams(searchDefaults)] },
  loaderDeps: ({ search: { range, from, to, compare, channelId } }) => ({
    period: { range, from, to, compare, channelId },
  }),
  // Runs only when the loader deps change. The loader prefetches these exact
  // options and the components subscribe to them, so the two can't drift apart.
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
  head: () => ({ meta: [{ title: pageTitle('Tổng quan') }] }),
  pendingComponent: DashboardPending,
  component: DashboardPage,
})

function DashboardPage() {
  const { data: todo } = useSuspenseQuery(dashboardQueries.todo)
  const can = usePermissions()
  return (
    <div className="space-y-page">
      <PageHeader title="Tổng quan" />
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

/** "28/11/2026 đến 27/12/2026" */
const days = (from: string, to: string) =>
  from === to ? formatDay(from) : `${formatDay(from)} đến ${formatDay(to)}`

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
          <h2 className="text-base font-semibold">Tình hình bán hàng</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {days(from, to)}, so với {days(previousFrom, previousTo)}
          </p>
        </div>
        <PeriodPicker summary={summary} />
      </div>

      {/* Short reloads keep the previous numbers on screen, dimmed, instead of a skeleton. */}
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
                  <CardHeader title="Theo kênh bán" />
                  <Channels channels={channels} />
                </Card>
              )}
              <Card>
                <CardHeader title="Cần để mắt" />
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
              <CardHeader title="Doanh thu gồm những gì" />
              <Breakdown summary={summary} />
            </Card>
            <Card>
              <CardHeader
                title="Bán chạy nhất"
                actions={
                  <SegmentedControl label="Xếp theo">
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
    label: 'Doanh thu',
    title: 'Doanh thu thuần',
    format: formatMoney,
    tick: formatMoneyCompact,
  },
  profit: { label: 'Lãi gộp', title: 'Lãi gộp', format: formatMoney, tick: formatMoneyCompact },
  orders: { label: 'Số đơn', title: 'Số đơn', format: formatCount, tick: formatCountCompact },
}

type Point = DashboardSummary['points'][number]

/** How the chart calls a step: an hour, a day, a month or a part of one. */
function pointNames({ date, until, hour }: Point) {
  if (hour !== null) return { label: `${hour}h đến ${hour + 1}h`, axisLabel: `${hour}h` }
  if (date === until) return { label: formatDayLong(date), axisLabel: formatDayShort(date) }
  return { label: days(date, until), axisLabel: formatMonth(date) }
}

function SalesChart({ summary, metric }: { summary: DashboardSummary; metric: DashboardMetric }) {
  const { compare } = Route.useSearch()
  const ordersBetween = useOrdersBetween()
  const { points, profit } = summary
  const { title, format, tick } = metrics[metric]
  const unit =
    points[0].hour !== null
      ? 'Giờ'
      : points.some(({ date, until }) => date !== until)
        ? 'Tháng'
        : 'Ngày'
  const chartTitle = `${title} theo ${unit.toLowerCase()}`
  return (
    <Card>
      <CardHeader
        title={chartTitle}
        actions={
          <SegmentedControl label="Biểu đồ">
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
        series={{ value: 'Kỳ này', previous: compare === 'year' ? 'Năm trước' : 'Kỳ trước' }}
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
            label: metric === 'orders' ? label : `${label}, ${formatCount(point.orders)} đơn hàng`,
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
  const comparison = compare === 'year' ? 'so với năm trước' : 'so với kỳ trước'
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
        label="Doanh thu thuần"
        value={formatMoney(sales.current)}
        change={sales}
        comparison={comparison}
        link={link}
      />
      {profit && (
        <StatTile
          label="Lãi gộp"
          value={formatMoney(profit.current)}
          change={profit}
          comparison={comparison}
        />
      )}
      <StatTile
        label="Đơn hàng"
        value={formatCount(orders.current)}
        change={orders}
        comparison={comparison}
        link={link}
      />
      <StatTile
        label="Giá trị đơn trung bình"
        value={formatMoney(averages.current)}
        change={averages}
        comparison={comparison}
      />
      <StatTile
        label="Khách mua lại"
        value={returning.of.current === 0 ? '–' : formatShare(shares.current)}
        hint={`${formatCount(returning.count.current)} trong ${formatCount(returning.of.current)} khách`}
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
    <div className="space-y-page" role="status" aria-label="Đang tải trang tổng quan">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
      </div>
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
