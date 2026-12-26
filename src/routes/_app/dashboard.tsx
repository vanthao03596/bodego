import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnChart } from '../../components/column-chart'
import { SegmentLink, SegmentedControl } from '../../components/links'
import { StatTile } from '../../components/stat-tile'
import { Card, CardHeader, PageHeader, Skeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { dashboardQueries } from '../../features/dashboard/api'
import { dashboardRanges, rangeDays } from '../../features/dashboard/model'
import type { DashboardRange, DashboardSummary } from '../../features/dashboard/model'
import { formatCount, formatDayLong, formatDayShort } from '../../lib/format'
import { formatMoney, formatMoneyCompact } from '../../lib/money'
import { loadQuery } from '../../lib/route-loading'
import { useIsRefreshing } from '../../lib/use-is-refreshing'
import { cn } from '../../lib/utils'

const searchDefaults = { range: '30d' } as const

const dashboardSearchSchema = z.object({
  range: z.enum(dashboardRanges).default(searchDefaults.range).catch(searchDefaults.range),
})

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: dashboardSearchSchema,
  // Default values stay out of the URL, so `/dashboard` and `/dashboard?range=30d` are one link.
  search: { middlewares: [stripSearchParams(searchDefaults)] },
  loaderDeps: ({ search: { range } }) => ({ range }),
  // Runs only when the loader deps change. The loader prefetches these exact
  // options and the components subscribe to them, so the two can't drift apart.
  context: ({ deps: { range } }) => ({
    summaryQueryOptions: dashboardQueries.summary(range),
  }),
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, context.summaryQueryOptions)
  },
  head: () => ({ meta: [{ title: pageTitle('Tổng quan') }] }),
  pendingComponent: DashboardPending,
  component: DashboardPage,
})

const rangeLabels: Record<DashboardRange, string> = {
  '7d': '7 ngày',
  '30d': '30 ngày',
  '90d': '90 ngày',
}

function DashboardPage() {
  const { summaryQueryOptions } = Route.useRouteContext()
  const { data: summary } = useSuspenseQuery(summaryQueryOptions)
  const { range } = Route.useSearch()
  const refreshing = useIsRefreshing()

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tổng quan"
        description={`${rangeLabels[range]} gần đây, so với ${rangeLabels[range]} trước đó.`}
        actions={
          <SegmentedControl label="Khoảng thời gian">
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
        <KpiGrid summary={summary} range={range} />
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader title="Doanh thu theo ngày" />
            <ColumnChart
              title="Doanh thu theo ngày"
              data={summary.daily.map((point) => ({
                key: point.date,
                label: `${formatDayLong(point.date)}, ${formatCount(point.orders)} đơn hàng`,
                axisLabel: formatDayShort(point.date),
                value: point.sales,
              }))}
              formatValue={formatMoney}
              formatTick={formatMoneyCompact}
            />
          </Card>
          <div className="space-y-6">
            <Card>
              <CardHeader title="Việc cần làm" />
              <Todo todo={summary.todo} />
            </Card>
            <Card>
              <CardHeader title="Bán chạy nhất" />
              <BestSellers products={summary.bestSellers} />
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}

function KpiGrid({ summary, range }: { summary: DashboardSummary; range: DashboardRange }) {
  const comparison = `so với ${rangeDays[range]} ngày trước`
  const { sales, orders, customers } = summary
  const average = (period: 'current' | 'previous') =>
    orders[period] === 0 ? 0 : Math.round(sales[period] / orders[period])
  const averages = { current: average('current'), previous: average('previous') }
  return (
    <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        label="Doanh thu"
        value={formatMoney(sales.current)}
        change={sales}
        comparison={comparison}
      />
      <StatTile
        label="Đơn hàng"
        value={formatCount(orders.current)}
        change={orders}
        comparison={comparison}
      />
      <StatTile
        label="Giá trị đơn trung bình"
        value={formatMoney(averages.current)}
        change={averages}
        comparison={comparison}
      />
      <StatTile
        label="Khách hàng mới"
        value={formatCount(customers.current)}
        change={customers}
        comparison={comparison}
      />
    </dl>
  )
}

const todoStyles =
  'flex items-baseline justify-between gap-4 rounded-md px-5 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800/50'

/** What's waiting right now, whatever the period above. */
function Todo({ todo }: { todo: DashboardSummary['todo'] }) {
  const orders = [
    { needs: 'shipping', label: 'Đơn chờ giao', count: todo.toShip },
    { needs: 'payment', label: 'Đơn chờ thu tiền', count: todo.unpaid, amount: todo.unpaidAmount },
    { needs: 'refund', label: 'Khách chờ hoàn tiền', count: todo.owed, amount: todo.owedAmount },
    { needs: 'return', label: 'Phiếu trả hàng đang mở', count: todo.openReturns },
  ] as const
  return (
    <ul className="pt-2 pb-3">
      {orders.map(({ needs, label, count, ...rest }) => (
        <li key={needs}>
          <Link to="/orders" search={{ needs }} className={todoStyles}>
            <span>
              {label}
              {'amount' in rest && count > 0 && (
                <span className="block text-gray-600 dark:text-gray-400">
                  {formatMoney(rest.amount)}
                </span>
              )}
            </span>
            <span className="font-semibold tabular-nums">{formatCount(count)}</span>
          </Link>
        </li>
      ))}
      <li>
        <Link to="/inventory" search={{ low: 'true' }} className={todoStyles}>
          <span>Biến thể sắp hết hàng</span>
          <span className="font-semibold tabular-nums">{formatCount(todo.lowStock)}</span>
        </Link>
      </li>
    </ul>
  )
}

function BestSellers({ products }: { products: DashboardSummary['bestSellers'] }) {
  if (products.length === 0) {
    return (
      <p className="px-5 pt-3 pb-5 text-sm text-gray-600 dark:text-gray-400">
        Chưa bán được gì trong thời gian này.
      </p>
    )
  }
  return (
    <ul className="divide-y divide-gray-100 px-5 pb-2 text-sm dark:divide-gray-800">
      {products.map(({ productId, title, quantity, sales }) => (
        <li key={productId ?? title} className="flex items-baseline justify-between gap-4 py-2.5">
          <div className="min-w-0">
            {productId === null ? (
              title
            ) : (
              <Link
                to="/products/$productId"
                params={{ productId }}
                className="font-medium hover:underline"
              >
                {title}
              </Link>
            )}
            <p className="text-gray-600 dark:text-gray-400">Đã bán {formatCount(quantity)}</p>
          </div>
          <span className="shrink-0 tabular-nums">{formatMoney(sales)}</span>
        </li>
      ))}
    </ul>
  )
}

function DashboardPending() {
  return (
    <div className="space-y-6" role="status" aria-label="Đang tải trang tổng quan">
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
