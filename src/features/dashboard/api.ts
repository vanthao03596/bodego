import { queryOptions } from '@tanstack/react-query'

import { http } from '../../lib/api/http'
import { dashboardSummarySchema, dashboardTodoSchema } from './model'
import type { DashboardRange } from './model'

/** Endpoints that aren't a CRUD collection are written by hand, like this one. */
export const dashboardQueries = {
  summary: (range: DashboardRange) =>
    queryOptions({
      queryKey: ['dashboard', 'summary', range],
      queryFn: ({ signal }) =>
        http.get('/dashboard/summary', dashboardSummarySchema, { query: { range }, signal }),
    }),
  todo: queryOptions({
    queryKey: ['dashboard', 'todo'],
    queryFn: ({ signal }) => http.get('/dashboard/todo', dashboardTodoSchema, { signal }),
  }),
}
