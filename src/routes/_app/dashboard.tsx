import { noop, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { rangeDays } from '../../api/dashboard'
import type { DashboardStats, Kpi } from '../../api/dashboard'
import { dashboardQueries, orderQueries } from '../../api/queries'
import { dashboardMetrics, dashboardRanges } from '../../api/types'
import type { DashboardMetric, DashboardRange, OrderSummary } from '../../api/types'
import { Button } from '../../components/button'
import { ColumnChart } from '../../components/column-chart'
import { TrendDownIcon, TrendUpIcon } from '../../components/icons'
import { SegmentLink, SegmentedControl } from '../../components/links'
import { OrderStatusBadge } from '../../components/status'
import { Avatar, Card, CardHeader, PageHeader, Skeleton } from '../../components/ui'
import {
  formatChange,
  formatCount,
  formatCountCompact,
  formatDayLong,
  formatDayShort,
  formatMoney,
  formatMoneyCompact,
  formatRelative,
} from '../../lib/format'
import { useIsRefreshing } from '../../lib/use-is-refreshing'
import { cn, errorMessage } from '../../lib/utils'

const searchDefaults = { range: '30d', metric: 'revenue' } as const

const dashboardSearchSchema = z.object({
  range: z.enum(dashboardRanges).default(searchDefaults.range).catch(searchDefaults.range),
  metric: z.enum(dashboardMetrics).default(searchDefaults.metric).catch(searchDefaults.metric),
})

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: dashboardSearchSchema,
  // Default values are left out of the URL, so `/dashboard` and
  // `/dashboard?range=30d` are the same canonical link.
  search: { middlewares: [stripSearchParams(searchDefaults)] },
  // `metric` only changes how the chart is drawn, so it isn't a loader
  // dependency: switching it re-renders without refetching.
  loaderDeps: ({ search: { range } }) => ({ range }),
  // Runs only when the loader deps change. The loader prefetches these exact
  // options and the components subscribe to them, so the two can't drift apart.
  context: ({ deps: { range } }) => ({
    dashboardStatsQueryOptions: dashboardQueries.stats(range),
    recentOrdersQueryOptions: orderQueries.recent(6),
  }),
  loader: async ({ context }) => {
    // Started first and not awaited: the page renders as soon as the stats
    // arrive, and the latest orders card fills in afterwards. That card shows
    // its own error, so a failure here is ignored.
    void context.queryClient.query(context.recentOrdersQueryOptions).catch(noop)
    // `staleTime: 'static'` returns cached stats right away, even old ones; the
    // component then refreshes them in the background if they're stale.
    await context.queryClient.query({
      ...context.dashboardStatsQueryOptions,
      staleTime: 'static',
    })
  },
  head: () => ({ meta: [{ title: 'Dashboard · Acme Admin' }] }),
  pendingComponent: DashboardPending,
  component: DashboardPage,
})

const rangeLabels: Record<DashboardRange, string> = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
}

const metricLabels: Record<DashboardMetric, string> = {
  revenue: 'Revenue',
  orders: 'Orders',
}

function DashboardPage() {
  const { dashboardStatsQueryOptions } = Route.useRouteContext()
  const { data: stats } = useSuspenseQuery(dashboardStatsQueryOptions)
  const { range } = Route.useSearch()
  const refreshing = useIsRefreshing()

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={`Store performance over the last ${rangeLabels[range]}, compared with the ${rangeLabels[range]} before.`}
        actions={
          <SegmentedControl label="Reporting period">
            {dashboardRanges.map((value) => (
              <SegmentLink
                key={value}
                from={Route.fullPath}
                search={(prev) => ({ ...prev, range: value })}
                activeOptions={{ exact: true }}
                resetScroll={false}
              >
                {rangeLabels[value]}
              </SegmentLink>
            ))}
          </SegmentedControl>
        }
      />

      {/* Short reloads keep the previous numbers on screen, dimmed, instead of a skeleton. */}
      <div className={cn('space-y-6 transition-opacity', refreshing && 'opacity-60')}>
        <KpiGrid stats={stats} range={range} />
        <MetricChartCard stats={stats} />
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="Latest orders"
              actions={
                <Link
                  to="/orders"
                  className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  All orders
                </Link>
              }
            />
            <LatestOrders />
          </Card>
          <TopCustomers stats={stats} />
        </div>
      </div>
    </div>
  )
}

function KpiGrid({ stats, range }: { stats: DashboardStats; range: DashboardRange }) {
  const comparison = `vs previous ${rangeDays[range]} days`
  const tiles = [
    { label: 'Revenue', kpi: stats.kpis.revenueCents, format: formatMoneyCompact },
    { label: 'Orders', kpi: stats.kpis.orders, format: formatCount },
    { label: 'Average order value', kpi: stats.kpis.averageOrderCents, format: formatMoney },
    { label: 'New customers', kpi: stats.kpis.newCustomers, format: formatCount },
  ]

  return (
    <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((tile) => (
        <StatTile key={tile.label} {...tile} comparison={comparison} />
      ))}
    </dl>
  )
}

function StatTile({
  label,
  kpi,
  format,
  comparison,
}: {
  label: string
  kpi: Kpi
  format: (value: number) => string
  comparison: string
}) {
  const up = kpi.current >= kpi.previous
  const Trend = up ? TrendUpIcon : TrendDownIcon
  return (
    <Card className="px-5 py-4">
      <dt className="text-sm text-gray-600 dark:text-gray-400">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tracking-tight">{format(kpi.current)}</dd>
      <dd className="mt-2 flex items-center gap-1.5 text-sm">
        <span
          className={cn(
            'inline-flex items-center gap-1 font-medium',
            up ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400',
          )}
        >
          <Trend className="size-3.5" />
          {formatChange(kpi.current, kpi.previous)}
        </span>
        <span className="text-gray-500 dark:text-gray-400">{comparison}</span>
      </dd>
    </Card>
  )
}

function MetricChartCard({ stats }: { stats: DashboardStats }) {
  const { metric } = Route.useSearch()
  const isRevenue = metric === 'revenue'
  const data = stats.daily.map((point) => ({
    key: point.date,
    label: formatDayLong(point.date),
    axisLabel: formatDayShort(point.date),
    value: isRevenue ? point.revenueCents : point.orders,
  }))

  return (
    <Card>
      <CardHeader
        title={`${metricLabels[metric]} per day`}
        actions={
          <SegmentedControl label="Chart metric">
            {dashboardMetrics.map((value) => (
              <SegmentLink
                key={value}
                from={Route.fullPath}
                search={(prev) => ({ ...prev, metric: value })}
                activeOptions={{ exact: true }}
                resetScroll={false}
              >
                {metricLabels[value]}
              </SegmentLink>
            ))}
          </SegmentedControl>
        }
      />
      <ColumnChart
        title={`${metricLabels[metric]} per day`}
        data={data}
        formatValue={isRevenue ? formatMoney : formatCount}
        formatTick={isRevenue ? formatMoneyCompact : formatCountCompact}
      />
    </Card>
  )
}

/**
 * The loader doesn't wait for this list, so it handles its own loading and
 * error states. If it fails, the rest of the dashboard stays.
 */
function LatestOrders() {
  const { recentOrdersQueryOptions } = Route.useRouteContext()
  const { data: orders, error, isFetching, refetch } = useQuery(recentOrdersQueryOptions)

  if (orders) return <LatestOrdersList orders={orders} />
  if (error && !isFetching) return <LatestOrdersError error={error} onRetry={() => void refetch()} />
  return <ListSkeleton rows={6} />
}

function LatestOrdersList({ orders }: { orders: Array<OrderSummary> }) {
  return (
    <ul className="divide-y divide-gray-100 px-5 pb-2 dark:divide-gray-800">
      {orders.map((order) => (
        <li key={order.id} className="flex items-center gap-3 py-3">
          <div className="min-w-0 flex-1">
            <Link
              to="/orders/$orderId"
              params={{ orderId: order.id }}
              className="font-medium hover:underline"
            >
              #{order.id}
            </Link>
            <p className="truncate text-sm text-gray-600 dark:text-gray-400">
              {order.customer.name} · {formatRelative(order.createdAt)}
            </p>
          </div>
          <OrderStatusBadge status={order.status} />
          <span className="w-24 text-right text-sm font-medium tabular-nums">
            {formatMoney(order.totalCents)}
          </span>
        </li>
      ))}
    </ul>
  )
}

function LatestOrdersError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div role="alert" className="mx-5 mb-5 rounded-md bg-red-50 p-4 text-sm dark:bg-red-950/40">
      <p className="font-medium text-red-900 dark:text-red-200">Latest orders didn't load</p>
      <p className="mt-1 text-red-800 dark:text-red-300">{errorMessage(error)}</p>
      <Button size="sm" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}

function TopCustomers({ stats }: { stats: DashboardStats }) {
  return (
    <Card>
      <CardHeader title="Top customers" />
      {stats.topCustomers.length === 0 ? (
        <p className="px-5 py-8 text-sm text-gray-600 dark:text-gray-400">
          No paid orders in this period.
        </p>
      ) : (
        <ol className="divide-y divide-gray-100 px-5 pb-2 dark:divide-gray-800">
          {stats.topCustomers.map((customer) => (
            <li key={customer.id} className="flex items-center gap-3 py-3">
              <Avatar name={customer.name} />
              <div className="min-w-0 flex-1">
                <Link
                  to="/customers/$customerId"
                  params={{ customerId: customer.id }}
                  className="font-medium hover:underline"
                >
                  {customer.name}
                </Link>
                <p className="truncate text-sm text-gray-600 dark:text-gray-400">
                  {formatCount(customer.orders)} {customer.orders === 1 ? 'order' : 'orders'}
                </p>
              </div>
              <span className="text-sm font-medium tabular-nums">
                {formatMoney(customer.revenueCents)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}

function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-4 px-5 py-4" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-3.5 w-40" />
          </div>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  )
}

function DashboardPending() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Card key={index} className="space-y-3 px-5 py-4">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-4 w-36" />
          </Card>
        ))}
      </div>
      <Card className="p-5">
        <Skeleton className="h-64 w-full" />
      </Card>
    </div>
  )
}
