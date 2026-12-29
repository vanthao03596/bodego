import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnChart } from '../../../components/column-chart'
import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton, useCanExport } from '../../../components/export-button'
import { RowLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { Card, CardHeader, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { buyerReport } from '../../../features/reports/api'
import { TOTAL, countColumn, moneyColumn } from '../../../features/reports/columns'
import { salesUnits } from '../../../features/reports/model'
import type { BuyerRow } from '../../../features/reports/model'
import { stepName, subjectHeaders } from '../../../features/reports/subjects'
import { UnitSegments } from '../../../features/reports/unit-segments'
import { usePermissions } from '../../../lib/auth/auth'
import { counted, formatDayShort, formatShare } from '../../../lib/format'
import { formatMoney, formatMoneyCompact } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'

const LIST = 'report-customers'
const { range, from, to, channelId } = periodSearch

const searchSchema = z.object({
  // Months of a year: people take a while to come back.
  range: range.unwrap().unwrap().default('year').catch('year'),
  from,
  to,
  channelId,
  by: z.enum(salesUnits).default('month').catch('month'),
})

export const Route = createFileRoute('/_app/reports/customers')({
  validateSearch: searchSchema,
  search: { middlewares: [stripSearchParams({ range: 'year', by: 'month' })] },
  loaderDeps: ({ search }) => ({ query: search }),
  loader: async ({ context: { queryClient }, deps: { query } }) => {
    deferQuery(queryClient, allChannelsQuery)
    await loadQuery(queryClient, buyerReport.query(query))
  },
  head: () => ({ meta: [{ title: pageTitle(m.new_and_returning_customers()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: CustomersReportPage,
})

const share = ({ returning, buyers }: BuyerRow) =>
  buyers === 0 ? null : formatShare(returning / buyers)

function CustomersReportPage() {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(buyerReport.query(query))
  const { by } = query
  const { totals } = report
  const can = usePermissions()
  const canExport = useCanExport()

  const name = (row: BuyerRow) => (row.id === TOTAL ? m.total() : stepName(by, row.from, row.to))
  const ordersOf = (row: BuyerRow) =>
    row.buyers + row.otherOrders > 0 && can('orders.view')
      ? ({
          to: '/orders',
          search: { state: 'valid', from: row.from, to: row.to, channelId: query.channelId },
        } as const)
      : undefined
  const count = (
    id: 'buyers' | 'new' | 'returning' | 'firstOrders' | 'repeatOrders',
    header: string,
    more?: Partial<ListColumn<BuyerRow, never>>,
  ) => countColumn<BuyerRow, never>(id, header, (row) => row[id], more)
  const columns: Array<ListColumn<BuyerRow, never>> = [
    {
      id: 'name',
      header: subjectHeaders[by],
      className: 'min-w-32',
      value: name,
      cell: (row) => {
        const link = ordersOf(row)
        return link ? <RowLink {...link}>{name(row)}</RowLink> : name(row)
      },
    },
    count('buyers', m.reports_customers()),
    count('new', m.reports_new_customers()),
    count('returning', m.reports_returning()),
    countColumn('share', m.reports_return_rate(), () => null, {
      value: share,
      cell: (row) => share(row) ?? '–',
    }),
    count('firstOrders', m.reports_first_orders(), { startsHidden: true }),
    count('repeatOrders', m.reports_repeat_orders(), { startsHidden: true }),
    moneyColumn('firstSales', m.reports_sales_to_new_customers(), ({ firstSales }) => firstSales),
    moneyColumn(
      'repeatSales',
      m.reports_sales_to_returning_customers(),
      ({ repeatSales }) => repeatSales,
    ),
    moneyColumn('sales', m.net_sales(), ({ sales }) => sales, { phone: 'aside' }),
  ]
  const title = m.reports_net_sales_by({ unit: subjectHeaders[by].toLowerCase() })

  return (
    <div className="space-y-page">
      <PageHeader
        title={m.new_and_returning_customers()}
        description={daysText(report.from, report.to)}
        actions={
          canExport && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={m.filename_new_and_returning_customers()}
              rows={buyerReport.export}
            />
          )
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <PeriodPicker shown={report} comparable={false} />
        <ColumnPicker list={LIST} columns={columns} />
      </div>
      <Card>
        <CardHeader title={title} actions={<UnitSegments />} />
        <ColumnChart
          title={title}
          series={{ value: m.reports_returning_customers(), previous: m.reports_new_customers() }}
          data={report.items.map((row) => ({
            key: row.id,
            label: name(row),
            axisLabel: formatDayShort(row.from),
            value: row.repeatSales,
            previous: row.firstSales,
            link: ordersOf(row),
          }))}
          formatValue={formatMoney}
          formatTick={formatMoneyCompact}
        />
      </Card>
      <ListResults
        list={LIST}
        data={report}
        caption={m.new_and_returning_customers()}
        columns={columns}
        sort={{ sort: 'at', dir: 'asc' }}
        summary={{ ...totals, id: TOTAL, from: report.from, to: report.to }}
        paged={false}
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {m.reports_new_customers_placed_their_first()}
        {totals.otherOrders > 0 &&
          ` ${m.reports_orders_of_deleted_customers({ count: counted(totals.otherOrders) })}`}
      </p>
    </div>
  )
}
