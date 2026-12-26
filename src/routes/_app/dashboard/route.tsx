import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnChart } from './-components/column-chart'
import { AreaLink, SegmentLink, SegmentedControl } from '../../../components/links'
import { StatTile } from './-components/stat-tile'
import { Card, CardHeader, PageHeader, Skeleton } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { dashboardQueries } from '../../../features/dashboard/api'
import { dashboardRanges } from '../../../features/dashboard/model'
import type { DashboardRange, DashboardSummary } from '../../../features/dashboard/model'
import { LatestOrders } from '../../../features/orders/latest-orders'
import type { OrderNeed } from '../../../features/orders/model'
import { Thumbnail } from '../../../features/products/thumbnail'
import { formatCount, formatDayLong, formatDayShort } from '../../../lib/format'
import { formatMoney, formatMoneyCompact } from '../../../lib/money'
import { usePermissions } from '../../../lib/auth/auth'
import { loadQuery } from '../../../lib/route-loading'
import { useIsRefreshing } from '../../../lib/use-is-refreshing'
import { cn } from '../../../lib/utils'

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

const ranges: Record<DashboardRange, { label: string; description: string; previous: string }> = {
  today: {
    label: 'Hôm nay',
    description: 'Hôm nay đến giờ này, so với hôm qua cùng giờ.',
    previous: 'cùng giờ hôm qua',
  },
  '7d': daysRange(7),
  '30d': daysRange(30),
  '90d': daysRange(90),
}

function daysRange(days: number) {
  return {
    label: `${days} ngày`,
    description: `${days} ngày gần đây, so với ${days} ngày trước đó.`,
    previous: `${days} ngày trước`,
  }
}

/** The orders that the numbers for these days count. */
const ordersBetween = (from: string, to: string) =>
  ({ to: '/orders', search: { from, to, state: 'valid' } }) as const

function DashboardPage() {
  const { summaryQueryOptions } = Route.useRouteContext()
  const { data: summary } = useSuspenseQuery(summaryQueryOptions)
  const { range } = Route.useSearch()
  const can = usePermissions()
  const refreshing = useIsRefreshing()
  const today = range === 'today'
  const chartTitle = today ? 'Doanh thu theo giờ' : 'Doanh thu theo ngày'

  return (
    <div className="space-y-6">
      <PageHeader title="Tổng quan" />

      <Todo todo={summary.todo} />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Tình hình bán hàng</h2>
          <p className="mt-1 text-sm text-muted-foreground">{ranges[range].description}</p>
        </div>
        <SegmentedControl label="Khoảng thời gian">
          {dashboardRanges.map((value) => (
            <SegmentLink
              key={value}
              from={Route.fullPath}
              search={(prev) => ({ ...prev, range: value })}
              activeOptions={{ exact: true }}
              resetScroll={false}
            >
              {ranges[value].label}
            </SegmentLink>
          ))}
        </SegmentedControl>
      </div>

      {/* Short reloads keep the previous numbers on screen, dimmed, instead of a skeleton. */}
      <div className={cn('space-y-6 transition-opacity', refreshing && 'opacity-60')}>
        <KpiGrid summary={summary} range={range} />
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader title={chartTitle} />
              <ColumnChart
                title={chartTitle}
                series={
                  today
                    ? { value: 'Hôm nay', previous: 'Hôm qua' }
                    : { value: ranges[range].label, previous: ranges[range].previous }
                }
                pointLabel={today ? 'Giờ' : 'Ngày'}
                data={summary.points.map((point) => ({
                  key: `${point.date} ${point.hour}`,
                  label: `${point.hour === null ? formatDayLong(point.date) : `${point.hour}h đến ${point.hour + 1}h`}, ${formatCount(point.orders)} đơn hàng`,
                  axisLabel: point.hour === null ? formatDayShort(point.date) : `${point.hour}h`,
                  value: point.sales,
                  previous: point.previousSales,
                  link: can('orders.view') ? ordersBetween(point.date, point.date) : undefined,
                }))}
                formatValue={formatMoney}
                formatTick={formatMoneyCompact}
              />
            </Card>
            {can('orders.view') && <LatestOrders count={5} />}
          </div>
          <Card>
            <CardHeader title="Bán chạy nhất" />
            <BestSellers products={summary.bestSellers} />
          </Card>
        </div>
      </div>
    </div>
  )
}

function KpiGrid({ summary, range }: { summary: DashboardSummary; range: DashboardRange }) {
  const comparison = `so với ${ranges[range].previous}`
  const { sales, orders, customers, points } = summary
  const average = (period: 'current' | 'previous') =>
    orders[period] === 0 ? 0 : Math.round(sales[period] / orders[period])
  const averages = { current: average('current'), previous: average('previous') }
  const can = usePermissions()
  const link = can('orders.view')
    ? ordersBetween(points[0].date, points[points.length - 1].date)
    : undefined
  return (
    <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <StatTile
        label="Doanh thu"
        value={formatMoney(sales.current)}
        change={sales}
        comparison={comparison}
        link={link}
      />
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
        label="Khách hàng mới"
        value={formatCount(customers.current)}
        change={customers}
        comparison={comparison}
        // Its list starts with the newest.
        link={can('customers.view') ? { to: '/customers' } : undefined}
      />
    </dl>
  )
}

/** What's waiting right now, whatever the period below. */
function Todo({ todo }: { todo: DashboardSummary['todo'] }) {
  const can = usePermissions()
  const items = [
    { label: 'Đơn chờ giao', count: todo.toShip, needs: 'orders.view', link: needing('shipping') },
    {
      label: 'Đơn chờ thu tiền',
      count: todo.unpaid,
      amount: todo.unpaidAmount,
      needs: 'orders.view',
      link: needing('payment'),
    },
    {
      label: 'Khách chờ hoàn tiền',
      count: todo.owed,
      amount: todo.owedAmount,
      needs: 'orders.view',
      link: needing('refund'),
    },
    {
      label: 'Phiếu trả hàng đang mở',
      count: todo.openReturns,
      needs: 'orders.view',
      link: needing('return'),
    },
    {
      label: 'Biến thể sắp hết hàng',
      count: todo.lowStock,
      needs: 'inventory.view',
      link: { to: '/inventory', search: { low: 'true' } },
    },
  ] as const
  const shown = items.filter(({ needs }) => can(needs))
  if (shown.length === 0) return null
  return (
    <Card>
      <CardHeader title="Việc cần làm" />
      <ul className="grid px-2 pt-2 pb-2 lg:grid-cols-5 lg:pt-1 lg:pb-3">
        {shown.map(({ label, count, link, ...rest }) => (
          <li key={label}>
            <Link
              {...link}
              className={cn(
                'flex min-h-11 items-center justify-between gap-4 rounded-md px-3 py-1.5 text-sm hover:bg-muted/50',
                'lg:h-full lg:flex-col-reverse lg:items-start lg:justify-end lg:gap-1 lg:py-2',
                // Nothing to do here, so it steps back.
                count === 0 && 'text-muted-foreground',
              )}
            >
              <span>
                {label}
                {'amount' in rest && count > 0 && (
                  <span className="block text-muted-foreground">{formatMoney(rest.amount)}</span>
                )}
              </span>
              <span
                className={cn('text-lg tabular-nums lg:text-2xl', count > 0 && 'font-semibold')}
              >
                {formatCount(count)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

const needing = (needs: OrderNeed) => ({ to: '/orders', search: { needs } }) as const

function BestSellers({ products }: { products: DashboardSummary['bestSellers'] }) {
  if (products.length === 0) {
    return (
      <p className="px-5 pt-3 pb-5 text-sm text-muted-foreground">
        Chưa bán được gì trong thời gian này.
      </p>
    )
  }
  return (
    <ul className="divide-y divide-divider px-5 pb-2 text-sm">
      {products.map(({ productId, title, imageId, quantity, sales }) => (
        <li key={productId ?? title} className="flex items-center gap-3 py-2.5">
          <Thumbnail imageId={imageId} />
          <div className="min-w-0 flex-1">
            {productId === null ? (
              title
            ) : (
              <AreaLink
                needs="products.view"
                to="/products/$productId"
                params={{ productId }}
                className="font-medium hover:underline"
              >
                {title}
              </AreaLink>
            )}
            <p className="text-muted-foreground">Đã bán {formatCount(quantity)}</p>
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
      </div>
      <Card className="p-5">
        <Skeleton className="h-52 w-full lg:h-24" />
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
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
