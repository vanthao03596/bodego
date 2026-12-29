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
import { counted, formatDayShort, taxName } from '../../../lib/format'
import { formatMoney, formatMoneyCompact } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { CategoryFilter } from './-components/category-filter'
import { salesColumns } from './-components/sales-columns'
import { m } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(m.sales_and_gross_profit()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: SalesReportPage,
})

const subjectNouns = {
  product: m.noun_product,
  variant: m.noun_variant,
  category: m.noun_category,
  channel: m.noun_sales_channel_short,
  city: m.noun_region,
  customer: m.noun_customer,
  staff: m.noun_staff_member,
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
        title={m.sales_and_gross_profit()}
        description={m.compared_with({
          days: daysText(from, to),
          before: daysText(previousFrom, previousTo),
        })}
        actions={
          canExport && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={m.filename_sales()}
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
            {m.reports_time()}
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
        caption={m.sales_and_gross_profit()}
        noun={isUnit(by) ? undefined : subjectNouns[by]}
        columns={columns}
        sort={{ sort, dir }}
        summary={{ ...everything, ...totals }}
        paged={!isUnit(by)}
        empty={
          <EmptyState
            title={m.reports_nothing_sold_yet()}
            description={m.reports_no_orders_in_this_period()}
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {m.reports_by_day_of_order_like({ tax: taxName() })}
        {by === 'staff' && ` ${m.reports_order_counts_for_staff_member()}`}
        {Boolean(totals.unknownCost) &&
          ` ${m.reports_orders_have_products_without_cost({ count: counted(totals.unknownCost ?? 0) })}`}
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
  const title = m.reports_net_sales_by({ unit: subjectHeaders[by].toLowerCase() })
  return (
    <Card>
      <CardHeader title={title} actions={<UnitSegments />} />
      <ColumnChart
        title={title}
        series={{
          value: m.this_period(),
          previous: compare === 'year' ? m.last_year() : m.previous_period(),
        }}
        data={report.items.map((row) => ({
          key: row.id,
          label: m.name_count_orders({
            name: stepName(by, row.from ?? '', row.to ?? ''),
            count: counted(row.orders),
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
