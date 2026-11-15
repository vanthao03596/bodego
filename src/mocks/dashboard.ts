import { dashboardRanges, rangeDays } from '../features/dashboard/model'
import type { DashboardSummary } from '../features/dashboard/model'
import type { User } from '../features/users/model'
import { ApiError } from '../lib/api/errors'
import { route } from './server'
import { userRows } from './users'

/** Local midnight `offset` days from today. Calendar math, so DST shifts can't skew buckets. */
function startOfDay(offset: number) {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() + offset)
  return date
}

function toDateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

const createdAt = (user: User) => Date.parse(user.createdAt)
const countUsers = (predicate: (user: User) => boolean) => userRows.filter(predicate).length

export const dashboardRoutes = [
  route('GET', '/dashboard/summary', ({ query }): DashboardSummary => {
    const range = dashboardRanges.find((value) => value === query.get('range'))
    if (!range) throw new ApiError(`Unknown range "${query.get('range')}".`, 400)

    // Windows are whole calendar days and include today.
    const days = rangeDays[range]
    const end = startOfDay(1).getTime()
    const start = startOfDay(1 - days).getTime()
    const previousStart = startOfDay(1 - days * 2).getTime()
    const createdBetween = (from: number, to: number) => (user: User) =>
      createdAt(user) >= from && createdAt(user) < to

    const daily = Array.from({ length: days }, (_, index) => ({
      date: toDateKey(startOfDay(1 - days + index)),
      newUsers: 0,
    }))
    const byDate = new Map(daily.map((point) => [point.date, point]))
    for (const user of userRows.filter(createdBetween(start, end))) {
      const point = byDate.get(toDateKey(new Date(createdAt(user))))
      if (point) point.newUsers++
    }

    return {
      kpis: {
        totalUsers: {
          current: countUsers((user) => createdAt(user) < end),
          previous: countUsers((user) => createdAt(user) < start),
        },
        newUsers: {
          current: countUsers(createdBetween(start, end)),
          previous: countUsers(createdBetween(previousStart, start)),
        },
        // An approximation: the mock has no status history, so today's status is used for both.
        activeUsers: {
          current: countUsers((user) => user.status === 'active' && createdAt(user) < end),
          previous: countUsers((user) => user.status === 'active' && createdAt(user) < start),
        },
      },
      daily,
    }
  }),
]
