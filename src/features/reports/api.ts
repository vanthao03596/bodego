import { queryOptions } from '@tanstack/react-query'

import { http } from '../../lib/api/http'
import type { QueryParams } from '../../lib/api/types'
import { salesReportSchema } from './model'

export const salesReportQuery = (query: QueryParams) =>
  queryOptions({
    queryKey: ['reports', 'sales', query],
    queryFn: ({ signal }) => http.get('/reports/sales', salesReportSchema, { query, signal }),
  })

/** All rows at once, for a file. Needs the permission to export, and is logged. */
export const exportSales = (query: QueryParams) =>
  http.get('/reports/sales/export', salesReportSchema, { query })
