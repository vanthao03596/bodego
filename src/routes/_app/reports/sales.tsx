import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnChart } from '../../../components/column-chart'
import type { ColumnDatum } from '../../../components/column-chart'
import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton, useCanExport } from '../../../components/export-button'
import { ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import { Card, CardHeader, EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodDefaults, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { salesReport } from '../../../features/reports/api'
import {
  costSorts,
  isUnit,
  salesGroups,
  salesSortKeys,
  salesSubjects,
} from '../../../features/reports/model'
import {
  everything,
  isUseful,
  ordersBehind,
  stepName,
  subjectHeaders,
} from '../../../features/reports/subjects'
import { ReportTabs } from '../../../features/reports/report-tabs'
import type { SalesReport, SalesRow, SalesUnit } from '../../../features/reports/model'
import { UnitSegments } from '../../../features/reports/unit-segments'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatDayShort, taxName } from '../../../lib/format'
import { formatMoney, formatMoneyCompact } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { CategoryFilter } from './-components/category-filter'
import { salesColumns } from './-components/sales-columns'
import { t } from '../../../lib/text'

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
    reportQueryOptions: salesReport.query(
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
  head: () => ({ meta: [{ title: pageTitle(t('Bán hàng và lãi gộp')) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: SalesReportPage,
})

const subjectNouns = {
  product: t('sản phẩm // noun'),
  variant: t('phân loại // noun'),
  category: t('danh mục // noun'),
  channel: t('kênh bán // noun'),
  city: t('khu vực // noun'),
  customer: t('khách hàng // noun'),
  staff: t('nhân viên // noun'),
}
function SalesReportPage() {
  const { reportQueryOptions } = Route.useRouteContext()
  const { data: report } = useSuspenseQuery(reportQueryOptions)
  const { by, sort, dir, channelId, categoryId } = Route.useSearch()
  const can = usePermissions()
  const canExport = useCanExport()
  const { from, to, previousFrom, previousTo, totals } = report

  const ordersOf = (row: SalesRow) =>
    row.orders > 0 && can('orders.view')
      ? ordersBehind(row, { by, from, to, channelId, categoryId, state: 'valid' })
      : undefined
  const columns = salesColumns({ by, ordersOf, costs: can('costs.view') })

  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Bán hàng và lãi gộp')}
        description={t('{days}, so với {before}', {
          days: daysText(from, to),
          before: daysText(previousFrom, previousTo),
        })}
        actions={
          canExport && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={t('ban-hang')}
              rows={salesReport.export}
            />
          )
        }
      />
      <div className="space-y-3">
        <ReportTabs>
          <ViewLink
            to="."
            search={(prev) => ({ ...prev, by: 'day', page: 1 })}
            selected={isUnit(by)}
            resetScroll={false}
          >
            {t('Thời gian')}
          </ViewLink>
          {salesSubjects.map(
            (subject) =>
              isUseful(subject) &&
              (subject !== 'customer' || can('customers.view')) && (
                <ViewLink
                  key={subject}
                  to="."
                  search={(prev) => ({ ...prev, by: subject, page: 1 })}
                  selected={by === subject}
                  resetScroll={false}
                >
                  {subjectHeaders[subject]}
                </ViewLink>
              ),
          )}
        </ReportTabs>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PeriodPicker shown={report}>
            <CategoryFilter />
          </PeriodPicker>
          <ColumnPicker list={LIST} columns={columns} />
        </div>
      </div>

      {isUnit(by) && <SalesChart by={by} report={report} ordersOf={ordersOf} />}
      <ListResults
        list={LIST}
        data={report}
        caption={t('Bán hàng và lãi gộp')}
        noun={isUnit(by) ? '' : subjectNouns[by]}
        columns={columns}
        sort={{ sort, dir }}
        summary={{ ...everything, ...totals }}
        paged={!isUnit(by)}
        empty={
          <EmptyState
            title={t('Chưa bán được gì')}
            description={t('Không có đơn hàng nào trong thời gian này với bộ lọc đang chọn.')}
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {t(
          'Tính theo ngày đặt đơn, như trang Tổng quan: hàng trả được trừ vào ngày khách đặt. Doanh thu thuần chưa gồm {tax} và phí giao, và không tính đơn đã hủy.',
          { tax: taxName() },
        )}
        {by === 'staff' && ` ${t('Đơn được tính cho nhân viên bấm đặt đơn.')}`}
        {Boolean(totals.unknownCost) &&
          ` ${t('{count} đơn có sản phẩm thiếu giá vốn nên không nằm trong giá vốn và lãi gộp.', { count: formatCount(totals.unknownCost ?? 0) })}`}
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
  const title = t('Doanh thu thuần theo {unit}', { unit: subjectHeaders[by].toLowerCase() })
  return (
    <Card>
      <CardHeader title={title} actions={<UnitSegments />} />
      <ColumnChart
        title={title}
        series={{
          value: t('Kỳ này'),
          previous: compare === 'year' ? t('Năm trước') : t('Kỳ trước'),
        }}
        data={report.items.map((row) => ({
          key: row.id,
          label: t('{name}, {count} đơn hàng', {
            name: stepName(by, row.from ?? '', row.to ?? ''),
            count: formatCount(row.orders),
          }),
          axisLabel: formatDayShort(row.from ?? ''),
          value: row.sales,
          previous: row.previousSales,
          link: ordersOf(row),
        }))}
        formatValue={formatMoney}
        formatTick={formatMoneyCompact}
      />
    </Card>
  )
}
