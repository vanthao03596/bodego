import { noop, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { Button } from '../../components/button'
import { ColumnChart } from '../../components/column-chart'
import { SegmentLink, SegmentedControl } from '../../components/links'
import { StatTile } from '../../components/stat-tile'
import { Avatar, Card, CardHeader, PageHeader, Skeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { dashboardQueries } from '../../features/dashboard/api'
import { dashboardRanges, rangeDays } from '../../features/dashboard/model'
import type { DashboardRange, DashboardSummary } from '../../features/dashboard/model'
import { usersResource } from '../../features/users/api'
import { UserStatusBadge } from '../../features/users/badges'
import type { User } from '../../features/users/model'
import {
  formatCount,
  formatCountCompact,
  formatDayLong,
  formatDayShort,
  formatRelative,
} from '../../lib/format'
import { useIsRefreshing } from '../../lib/use-is-refreshing'
import { cn, errorMessage } from '../../lib/utils'

/*
 * A placeholder dashboard that shows the patterns a real one needs: URL state
 * for the period, KPI tiles, a chart, and a card that loads after the page.
 * Replace the summary endpoint and the tiles with your own metrics.
 */

const searchDefaults = { range: '30d' } as const

const dashboardSearchSchema = z.object({
  range: z.enum(dashboardRanges).default(searchDefaults.range).catch(searchDefaults.range),
})

const latestUsersQuery = { sort: 'createdAt', dir: 'desc', page: 1, pageSize: 6 } as const

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: dashboardSearchSchema,
  // Default values stay out of the URL, so `/dashboard` and `/dashboard?range=30d` are one link.
  search: { middlewares: [stripSearchParams(searchDefaults)] },
  loaderDeps: ({ search: { range } }) => ({ range }),
  // Runs only when the loader deps change. The loader prefetches these exact
  // options and the components subscribe to them, so the two can't drift apart.
  context: ({ deps: { range } }) => ({
    summaryQueryOptions: dashboardQueries.summary(range),
    latestUsersQueryOptions: usersResource.queries.list(latestUsersQuery),
  }),
  loader: async ({ context }) => {
    // Started first and not awaited: the page renders as soon as the summary
    // arrives, and the latest users card fills in afterwards. That card shows
    // its own error, so a failure here is ignored.
    void context.queryClient.query(context.latestUsersQueryOptions).catch(noop)
    // `staleTime: 'static'` returns cached data right away, even old data; the
    // component then refreshes it in the background if it's stale.
    await context.queryClient.query({ ...context.summaryQueryOptions, staleTime: 'static' })
  },
  head: () => ({ meta: [{ title: pageTitle('Dashboard') }] }),
  pendingComponent: DashboardPending,
  component: DashboardPage,
})

const rangeLabels: Record<DashboardRange, string> = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
}

function DashboardPage() {
  const { summaryQueryOptions } = Route.useRouteContext()
  const { data: summary } = useSuspenseQuery(summaryQueryOptions)
  const { range } = Route.useSearch()
  const refreshing = useIsRefreshing()

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={`The last ${rangeLabels[range]}, compared with the ${rangeLabels[range]} before.`}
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
        <KpiGrid summary={summary} range={range} />
        <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader title="New users per day" />
            <ColumnChart
              title="New users per day"
              data={summary.daily.map((point) => ({
                key: point.date,
                label: formatDayLong(point.date),
                axisLabel: formatDayShort(point.date),
                value: point.newUsers,
              }))}
              formatValue={formatCount}
              formatTick={formatCountCompact}
            />
          </Card>
          <Card>
            <CardHeader
              title="Latest users"
              actions={
                <Link
                  to="/users"
                  search={{ sort: 'createdAt', dir: 'desc' }}
                  className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  All users
                </Link>
              }
            />
            <LatestUsers />
          </Card>
        </div>
      </div>
    </div>
  )
}

function KpiGrid({ summary, range }: { summary: DashboardSummary; range: DashboardRange }) {
  const comparison = `vs previous ${rangeDays[range]} days`
  const { totalUsers, newUsers, activeUsers } = summary.kpis
  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      <StatTile
        label="Total users"
        value={formatCount(totalUsers.current)}
        change={totalUsers}
        comparison={comparison}
      />
      <StatTile
        label="New users"
        value={formatCount(newUsers.current)}
        change={newUsers}
        comparison={comparison}
      />
      <StatTile
        label="Active users"
        value={formatCount(activeUsers.current)}
        change={activeUsers}
        comparison={comparison}
      />
    </dl>
  )
}

/**
 * The loader doesn't wait for this list, so it handles its own loading and
 * error states. If it fails, the rest of the dashboard stays.
 */
function LatestUsers() {
  const { latestUsersQueryOptions } = Route.useRouteContext()
  const { data, error, isFetching, refetch } = useQuery(latestUsersQueryOptions)

  if (data) return <LatestUsersList users={data.items} />
  if (error && !isFetching) {
    return (
      <div role="alert" className="mx-5 mb-5 rounded-md bg-red-50 p-4 text-sm dark:bg-red-950/40">
        <p className="font-medium text-red-900 dark:text-red-200">Latest users didn't load</p>
        <p className="mt-1 text-red-800 dark:text-red-300">{errorMessage(error)}</p>
        <Button size="sm" className="mt-3" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-4 px-5 py-4" aria-hidden="true">
      {Array.from({ length: latestUsersQuery.pageSize }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3.5 w-40" />
          </div>
        </div>
      ))}
    </div>
  )
}

function LatestUsersList({ users }: { users: Array<User> }) {
  if (users.length === 0) {
    return <p className="px-5 py-8 text-sm text-gray-600 dark:text-gray-400">No users yet.</p>
  }
  return (
    <ul className="divide-y divide-gray-100 px-5 pb-2 dark:divide-gray-800">
      {users.map((user) => (
        <li key={user.id} className="flex items-center gap-3 py-3">
          <Avatar name={user.name} />
          <div className="min-w-0 flex-1">
            <Link
              to="/users/$userId"
              params={{ userId: user.id }}
              className="font-medium hover:underline"
            >
              {user.name}
            </Link>
            <p className="truncate text-sm text-gray-600 dark:text-gray-400">
              Joined {formatRelative(user.createdAt)}
            </p>
          </div>
          <UserStatusBadge status={user.status} />
        </li>
      ))}
    </ul>
  )
}

function DashboardPending() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <div className="space-y-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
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
