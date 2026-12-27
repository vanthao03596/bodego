import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnChart } from '../../../components/column-chart'
import type { ColumnDatum } from '../../../components/column-chart'
import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton } from '../../../components/export-button'
import { RecordField } from '../../../components/form-fields'
import { SegmentLink, SegmentedControl, ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import { Card, CardHeader, EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodDefaults, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { exportSales, salesReportQuery } from '../../../features/reports/api'
import {
  costSorts,
  isUnit,
  salesGroups,
  salesSortKeys,
  salesSubjects,
  salesUnits,
} from '../../../features/reports/model'
import type { SalesReport, SalesRow, SalesUnit } from '../../../features/reports/model'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatDayShort } from '../../../lib/format'
import { formatMoney, formatMoneyCompact } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { TOTAL, salesColumns, stepName } from './-components/sales-columns'

const LIST = 'report-sales'

const search = createListSearch({
  sortKeys: salesSortKeys,
  defaultSort: 'sales',
  defaultDir: 'desc',
  filters: {
    ...periodSearch,
    by: z.enum(salesGroups).default('day').catch('day'),
    categoryId: z.number().int().positive().optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/reports/sales')({
  validateSearch: search.schema,
  search: {
    middlewares: [stripSearchParams({ ...search.defaults, ...periodDefaults, by: 'day' })],
  },
  loaderDeps: ({ search: { q: _q, view: _view, ...query } }) => ({ query }),
  context: ({ deps: { query }, context: { auth } }) => ({
    reportQueryOptions: salesReportQuery(
      // Someone's link can sort by what this person may not see.
      costSorts.includes(query.sort) && !allows(auth.getUser(), 'costs.view')
        ? { ...query, sort: 'sales' }
        : query,
    ),
  }),
  loader: async ({ context: { queryClient, reportQueryOptions } }) => {
    deferQuery(queryClient, allChannelsQuery)
    deferQuery(queryClient, allCategoriesQuery)
    await loadQuery(queryClient, reportQueryOptions)
  },
  head: () => ({ meta: [{ title: pageTitle('Bán hàng và lãi gộp') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: SalesReportPage,
})

const subjectLabels: Record<(typeof salesSubjects)[number], string> = {
  product: 'Sản phẩm',
  variant: 'Phân loại',
  category: 'Danh mục',
  channel: 'Kênh bán',
  city: 'Khu vực',
  customer: 'Khách hàng',
}
const subjectNouns = {
  product: 'sản phẩm',
  variant: 'phân loại',
  category: 'danh mục',
  channel: 'kênh bán',
  city: 'khu vực',
  customer: 'khách hàng',
}
const unitLabels: Record<SalesUnit, string> = { day: 'Ngày', week: 'Tuần', month: 'Tháng' }

function SalesReportPage() {
  const { reportQueryOptions } = Route.useRouteContext()
  const { data: report } = useSuspenseQuery(reportQueryOptions)
  const { by, sort, dir, channelId, categoryId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: categories } = useQuery(allCategoriesQuery)
  const can = usePermissions()
  const phone = useIsPhone()
  const { from, to, previousFrom, previousTo, totals } = report

  /** The orders that a row counts. None for what has no name to look for, like a deleted product. */
  const ordersOf = (row: SalesRow) => {
    const { productId, variantId, customerId } = row
    const known = {
      day: row.from,
      week: row.from,
      month: row.from,
      product: productId,
      variant: variantId,
      category: row.categoryId,
      channel: row.channelId,
      city: row.name,
      customer: customerId,
    }[by]
    if (row.id !== TOTAL && !known) return undefined
    if (row.orders === 0 || !can('orders.view')) return undefined
    return {
      to: '/orders',
      search: {
        state: 'valid',
        from: row.from ?? from,
        to: row.to ?? to,
        channelId: row.channelId ?? channelId,
        categoryId: row.categoryId ?? categoryId,
        productId: productId ?? undefined,
        variantId: variantId ?? undefined,
        customerId: customerId ?? undefined,
        city: by === 'city' ? (row.name ?? undefined) : undefined,
      },
    } as const
  }
  const columns = salesColumns({ by, ordersOf, costs: can('costs.view') })
  const total: SalesRow = {
    ...totals,
    id: TOTAL,
    name: null,
    variant: null,
    sku: null,
    from: null,
    to: null,
    productId: null,
    variantId: null,
    categoryId: null,
    channelId: null,
    customerId: null,
  }

  return (
    <div className="space-y-page">
      <PageHeader
        title="Bán hàng và lãi gộp"
        description={`${daysText(from, to)}, so với ${daysText(previousFrom, previousTo)}`}
        actions={
          // A phone has no room for it, and little use.
          can('export') &&
          !phone && (
            <ExportButton list={LIST} columns={columns} name="ban-hang" rows={exportSales} />
          )
        }
      />
      <div className="space-y-3">
        <div className="border-b border-border">
          <nav
            aria-label="Xem theo"
            className="-mb-px flex [scrollbar-width:none] gap-5 overflow-x-auto"
          >
            <ViewLink
              to="."
              search={(prev) => ({ ...prev, by: 'day', page: 1 })}
              selected={isUnit(by)}
              resetScroll={false}
            >
              Thời gian
            </ViewLink>
            {salesSubjects.map(
              (subject) =>
                (subject !== 'customer' || can('customers.view')) && (
                  <ViewLink
                    key={subject}
                    to="."
                    search={(prev) => ({ ...prev, by: subject, page: 1 })}
                    selected={by === subject}
                    resetScroll={false}
                  >
                    {subjectLabels[subject]}
                  </ViewLink>
                ),
            )}
          </nav>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PeriodPicker shown={report}>
            {categories && (categories.items.length > 0 || categoryId !== undefined) && (
              <RecordField
                label="Danh mục"
                emptyLabel="Mọi danh mục"
                options={categories.items}
                value={categoryId}
                onValueChange={(id) =>
                  void navigate({
                    search: (prev) => ({ ...prev, categoryId: id ?? undefined, page: 1 }),
                    resetScroll: false,
                  })
                }
              />
            )}
          </PeriodPicker>
          <ColumnPicker list={LIST} columns={columns} />
        </div>
      </div>

      {isUnit(by) && <SalesChart by={by} report={report} ordersOf={ordersOf} />}
      <ListResults
        list={LIST}
        data={report}
        caption="Bán hàng và lãi gộp"
        noun={isUnit(by) ? '' : subjectNouns[by]}
        columns={columns}
        rowKey={(row) => row.id}
        sort={{ sort, dir }}
        summary={total}
        paged={!isUnit(by)}
        empty={
          <EmptyState
            title="Chưa bán được gì"
            description="Không có đơn hàng nào trong thời gian này với bộ lọc đang chọn."
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        Tính theo ngày đặt đơn, như trang Tổng quan: hàng trả được trừ vào ngày khách đặt. Doanh thu
        thuần chưa gồm VAT và phí giao, và không tính đơn đã hủy.
        {Boolean(totals.unknownCost) &&
          ` ${formatCount(totals.unknownCost ?? 0)} đơn có sản phẩm thiếu giá vốn nên không nằm trong giá vốn và lãi gộp.`}
      </p>
    </div>
  )
}

interface SalesChartProps {
  by: SalesUnit
  report: SalesReport
  ordersOf: (row: SalesRow) => ColumnDatum['link']
}

function SalesChart({ by, report, ordersOf }: SalesChartProps) {
  const { compare } = Route.useSearch()
  const title = `Doanh thu thuần theo ${unitLabels[by].toLowerCase()}`
  return (
    <Card>
      <CardHeader
        title={title}
        actions={
          <SegmentedControl label="Chia theo">
            {salesUnits.map((unit) => (
              <SegmentLink
                key={unit}
                from={Route.fullPath}
                search={(prev) => ({ ...prev, by: unit })}
                activeOptions={{ exact: true }}
                resetScroll={false}
              >
                {unitLabels[unit]}
              </SegmentLink>
            ))}
          </SegmentedControl>
        }
      />
      <ColumnChart
        title={title}
        series={{ value: 'Kỳ này', previous: compare === 'year' ? 'Năm trước' : 'Kỳ trước' }}
        pointLabel={unitLabels[by]}
        data={report.items.map((row) => ({
          key: row.id,
          label: `${stepName(by, row.from ?? '', row.to ?? '')}, ${formatCount(row.orders)} đơn hàng`,
          axisLabel: formatDayShort(row.from ?? ''),
          value: row.sales,
          previous: row.previousSales,
          link: ordersOf(row),
        }))}
        formatValue={formatMoney}
        formatTick={formatMoneyCompact}
        table={false}
      />
    </Card>
  )
}
