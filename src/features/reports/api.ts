import { queryOptions } from '@tanstack/react-query'
import type { ZodType } from 'zod'

import { http } from '../../lib/api/http'
import type { QueryParams } from '../../lib/api/types'
import {
  buyerReportSchema,
  discountReportSchema,
  paymentListSchema,
  paymentReportSchema,
  returnReasonsSchema,
  returnReportSchema,
  salesReportSchema,
  stockHealthSchema,
  stockReportSchema,
  taxDocumentsSchema,
  taxReportSchema,
  unpaidReportSchema,
} from './model'

/** A report on screen, and all of its rows at once for a file: that needs the permission to export, and is logged. */
function report<T>(path: string, schema: ZodType<T>) {
  return {
    query: (query: QueryParams) =>
      // oxlint-disable-next-line @tanstack/query/exhaustive-deps -- Each path has one schema.
      queryOptions({
        queryKey: ['reports', path, query],
        queryFn: ({ signal }) => http.get(`/reports/${path}`, schema, { query, signal }),
      }),
    export: (query: QueryParams) => http.get(`/reports/${path}/export`, schema, { query }),
  }
}

export const salesReport = report('sales', salesReportSchema)
export const paymentReport = report('payments', paymentReportSchema)
export const paymentList = report('payments/entries', paymentListSchema)
export const unpaidReport = report('unpaid', unpaidReportSchema)
export const taxReport = report('tax', taxReportSchema)
export const taxDocuments = report('tax/entries', taxDocumentsSchema)
export const stockReport = report('stock', stockReportSchema)
export const stockHealth = report('stock-health', stockHealthSchema)
export const returnReport = report('returns', returnReportSchema)
export const returnReasonReport = report('returns/reasons', returnReasonsSchema)
export const discountReport = report('discounts', discountReportSchema)
export const buyerReport = report('customers', buyerReportSchema)
