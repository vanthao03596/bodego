import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnChart } from '../../../components/column-chart'
import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton } from '../../../components/export-button'
import { RowLink, SegmentLink, SegmentedControl } from '../../../components/links'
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
import { usePermissions } from '../../../lib/auth/auth'
import { formatCount, formatDayShort, formatShare } from '../../../lib/format'
import { formatMoney, formatMoneyCompact } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('Khách mới và quay lại')) }] }),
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
  const phone = useIsPhone()

  const name = (row: BuyerRow) =>
    row.id === TOTAL ? t('Tổng cộng') : stepName(by, row.from, row.to)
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
    count('buyers', t('Khách mua')),
    count('new', t('Khách mới')),
    count('returning', t('Quay lại // of customers')),
    countColumn('share', t('Tỷ lệ quay lại'), () => null, {
      value: share,
      cell: (row) => share(row) ?? '–',
    }),
    count('firstOrders', t('Đơn đầu tiên'), { startsHidden: true }),
    count('repeatOrders', t('Đơn mua lại'), { startsHidden: true }),
    moneyColumn('firstSales', t('Doanh thu khách mới'), ({ firstSales }) => firstSales),
    moneyColumn('repeatSales', t('Doanh thu quay lại'), ({ repeatSales }) => repeatSales),
    moneyColumn('sales', t('Doanh thu thuần'), ({ sales }) => sales, { phone: 'aside' }),
  ]
  const title = t('Doanh thu thuần theo {unit}', {
    unit: subjectHeaders[by].toLowerCase(),
  })

  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Khách mới và quay lại')}
        description={daysText(report.from, report.to)}
        actions={
          // A phone has no room for it, and little use.
          can('export') &&
          !phone && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={t('khach-moi-quay-lai')}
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
        <CardHeader
          title={title}
          actions={
            <SegmentedControl label={t('Chia theo')}>
              {salesUnits.map((unit) => (
                <SegmentLink
                  key={unit}
                  from={Route.fullPath}
                  search={(prev) => ({ ...prev, by: unit })}
                  activeOptions={{ exact: true }}
                  resetScroll={false}
                >
                  {subjectHeaders[unit]}
                </SegmentLink>
              ))}
            </SegmentedControl>
          }
        />
        <ColumnChart
          title={title}
          series={{ value: t('Khách quay lại'), previous: t('Khách mới') }}
          pointLabel={subjectHeaders[by]}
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
          table={false}
        />
      </Card>
      <ListResults
        list={LIST}
        data={report}
        caption={t('Khách mới và quay lại')}
        noun=""
        columns={columns}
        rowKey={({ id }) => id}
        sort={{ sort: 'at', dir: 'asc' }}
        summary={{ ...totals, id: TOTAL, from: report.from, to: report.to }}
        paged={false}
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {t(
          'Khách mới là khách có đơn đầu tiên trong thời gian đó, khách quay lại là khách đã từng mua trước đơn này. Ai mua lần đầu rồi mua lại trong cùng một kỳ được tính ở cả hai cột, nên hai cột cộng lại có thể nhiều hơn số khách mua. Doanh thu chia theo từng đơn nên không bị trùng. Không tính đơn đã hủy.',
        )}
        {totals.otherOrders > 0 &&
          ` ${t('{count} đơn của khách đã xóa chỉ nằm trong doanh thu thuần.', { count: formatCount(totals.otherOrders) })}`}
      </p>
    </div>
  )
}
