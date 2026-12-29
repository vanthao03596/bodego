import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { z } from 'zod'

import { ColumnChart } from '../../../components/column-chart'
import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton } from '../../../components/export-button'
import { ChoiceField } from '../../../components/form-fields'
import { RowLink, SegmentLink, SegmentedControl, ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { Card, CardHeader, EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodDefaults, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { gatewayLabels, gatewayName, gateways } from '../../../features/orders/model'
import { paymentList, paymentReport } from '../../../features/reports/api'
import { Change, TOTAL, minus, moneyColumn, monthText } from '../../../features/reports/columns'
import { paymentGroups, salesUnits } from '../../../features/reports/model'
import type { Payment, PaymentReport, PaymentRow, SalesUnit } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatDateTime, formatDayShort, taxName } from '../../../lib/format'
import { amountCell, formatMoney, formatMoneyCompact } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { t } from '../../../lib/text'

const search = createListSearch({
  sortKeys: ['at', 'amount'],
  defaultSort: 'at',
  defaultDir: 'desc',
  filters: {
    ...periodSearch,
    by: z.enum(paymentGroups).default('day').catch('day'),
    gateway: z.string().max(40).optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/reports/payments')({
  validateSearch: search.schema,
  search: {
    middlewares: [stripSearchParams({ ...search.defaults, ...periodDefaults, by: 'day' })],
  },
  loaderDeps: ({ search: { q: _q, view: _view, ...query } }) => ({ query }),
  loader: async ({ context: { queryClient }, deps: { query } }) => {
    deferQuery(queryClient, allChannelsQuery)
    if (query.by === 'entry') await loadQuery(queryClient, paymentList.query(query))
    else await loadQuery(queryClient, paymentReport.query(query))
  },
  head: () => ({ meta: [{ title: pageTitle(t('Tiền đã thu')) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: PaymentsPage,
})

function PaymentsPage() {
  const { by } = Route.useSearch()
  return by === 'entry' ? <Entries /> : <Sums by={by} />
}

const unitLabels: Record<SalesUnit, string> = {
  day: t('Ngày // a unit'),
  week: t('Tuần'),
  month: t('Tháng'),
}

/** "11/2026" or "28/11/2026" */
const stepName = (by: SalesUnit, from: string, to: string) =>
  by === 'month' ? monthText(from, to) : daysText(from, to)

interface LayoutProps {
  shown: { from: string; to: string; previousFrom?: string; previousTo?: string }
  exportButton: ReactNode
  columnPicker: ReactNode
  children: ReactNode
}

function Layout({ shown, exportButton, columnPicker, children }: LayoutProps) {
  const { by, gateway } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { from, to, previousFrom, previousTo } = shown
  const can = usePermissions()
  const phone = useIsPhone()
  const known: ReadonlyArray<string> = gateways
  const labels: Record<string, string> = gatewayLabels
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Tiền đã thu')}
        description={
          previousFrom && previousTo
            ? t('{days}, so với {before}', {
                days: daysText(from, to),
                before: daysText(previousFrom, previousTo),
              })
            : daysText(from, to)
        }
        // A phone has no room for it, and little use.
        actions={can('export') && !phone && exportButton}
      />
      <div className="space-y-3">
        <ReportTabs>
          <ViewLink
            to="."
            search={(prev) => ({ ...prev, by: 'day', page: 1 })}
            selected={by !== 'gateway' && by !== 'entry'}
            resetScroll={false}
          >
            {t('Thời gian')}
          </ViewLink>
          <ViewLink
            to="."
            search={(prev) => ({ ...prev, by: 'gateway', page: 1 })}
            selected={by === 'gateway'}
            resetScroll={false}
          >
            {t('Hình thức thanh toán')}
          </ViewLink>
          <ViewLink
            to="."
            search={(prev) => ({ ...prev, by: 'entry', page: 1 })}
            selected={by === 'entry'}
            resetScroll={false}
          >
            {t('Từng lần thu, hoàn')}
          </ViewLink>
        </ReportTabs>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PeriodPicker shown={shown} comparable={by !== 'entry'}>
            <ChoiceField
              label={t('Hình thức thanh toán')}
              emptyLabel={t('Mọi hình thức')}
              options={gateway && !known.includes(gateway) ? [...known, gateway] : known}
              labels={gateway ? { ...labels, [gateway]: gatewayName(gateway) } : labels}
              value={gateway}
              onValueChange={(next) =>
                void navigate({
                  search: (prev) => ({ ...prev, gateway: next, page: 1 }),
                  resetScroll: false,
                })
              }
            />
          </PeriodPicker>
          {columnPicker}
        </div>
      </div>
      {children}
      <p className="max-w-prose text-sm text-muted-foreground">
        {t(
          'Tính theo ngày tiền được ghi nhận trên đơn, không phải ngày đặt. Số này là tiền khách trả, đã gồm {tax} và phí giao, nên không bằng doanh thu thuần.',
          { tax: taxName() },
        )}
      </p>
    </div>
  )
}

const nothing = (
  <EmptyState
    title={t('Chưa có khoản thu nào')}
    description={t('Không có lần thu hay hoàn tiền nào trong thời gian này với bộ lọc đang chọn.')}
  />
)

function Sums({ by }: { by: SalesUnit | 'gateway' }) {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(paymentReport.query(query))
  const { totals } = report
  const list = 'report-payments'

  /** The payments that a row adds up. */
  const entriesOf = (row: PaymentRow) => {
    if (row.payments === 0) return undefined
    const { from, to, gateway } = row
    return {
      to: '/reports/payments',
      search: {
        ...query,
        by: 'entry',
        page: 1,
        ...(from && to && { from, to }),
        ...(gateway && { gateway }),
      },
    } as const
  }
  const columns: Array<ListColumn<PaymentRow, never>> = [
    {
      id: 'name',
      header: by === 'gateway' ? t('Hình thức') : unitLabels[by],
      className: 'min-w-32',
      value: (row) => rowName(by, row),
      cell: (row) => {
        const link = entriesOf(row)
        return link ? <RowLink {...link}>{rowName(by, row)}</RowLink> : rowName(by, row)
      },
    },
    {
      id: 'payments',
      header: t('Số lần'),
      align: 'right',
      value: ({ payments }) => payments,
      cell: ({ payments }) => formatCount(payments),
    },
    moneyColumn('collected', t('Đã thu'), ({ collected }) => collected),
    moneyColumn('refunded', t('Đã hoàn'), ({ refunded }) => minus(refunded)),
    moneyColumn('net', t('Thực thu'), ({ net }) => net, { phone: 'aside' }),
    moneyColumn('previousNet', t('So kỳ trước'), ({ previousNet }) => previousNet, {
      value: { [t('Thực thu kỳ trước')]: ({ previousNet }) => amountCell(previousNet) },
      cell: ({ net, previousNet }) => <Change current={net} previous={previousNet} />,
    }),
    // Which ways there are depends on the period.
    ...(by === 'gateway'
      ? []
      : Object.keys(totals.gateways)
          .toSorted((a, b) => (totals.gateways[b] ?? 0) - (totals.gateways[a] ?? 0))
          .map((gateway) =>
            moneyColumn<PaymentRow, never>(
              `gateway-${gateway}`,
              gatewayName(gateway),
              (row) => row.gateways[gateway] ?? 0,
            ),
          )),
  ]
  return (
    <Layout
      shown={report}
      exportButton={
        <ExportButton
          list={list}
          columns={columns}
          name={t('tien-da-thu')}
          rows={paymentReport.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      {by !== 'gateway' && <PaymentChart by={by} report={report} entriesOf={entriesOf} />}
      <ListResults
        list={list}
        data={report}
        caption={t('Tiền đã thu')}
        noun=""
        columns={columns}
        rowKey={({ id }) => id}
        sort={{ sort: 'at', dir: 'asc' }}
        summary={{ ...totals, id: TOTAL, from: null, to: null, gateway: null }}
        paged={false}
        empty={nothing}
      />
    </Layout>
  )
}

function rowName(by: SalesUnit | 'gateway', { id, from, to }: PaymentRow) {
  if (id === TOTAL) return t('Tổng cộng')
  if (by === 'gateway') return gatewayName(id)
  return stepName(by, from ?? '', to ?? '')
}

interface PaymentChartProps {
  by: SalesUnit
  report: PaymentReport
  entriesOf: (row: PaymentRow) => { to: '/reports/payments'; search: object } | undefined
}

function PaymentChart({ by, report, entriesOf }: PaymentChartProps) {
  const { compare } = Route.useSearch()
  const title = t('Thực thu theo {unit}', { unit: unitLabels[by].toLowerCase() })
  return (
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
                {unitLabels[unit]}
              </SegmentLink>
            ))}
          </SegmentedControl>
        }
      />
      <ColumnChart
        title={title}
        series={{
          value: t('Kỳ này'),
          previous: compare === 'year' ? t('Năm trước') : t('Kỳ trước'),
        }}
        pointLabel={unitLabels[by]}
        data={report.items.map((row) => ({
          key: row.id,
          label: stepName(by, row.from ?? '', row.to ?? ''),
          axisLabel: formatDayShort(row.from ?? ''),
          value: row.net,
          previous: row.previousNet,
          link: entriesOf(row),
        }))}
        formatValue={formatMoney}
        formatTick={formatMoneyCompact}
        table={false}
      />
    </Card>
  )
}

function Entries() {
  const { query } = Route.useLoaderDeps()
  const { data: payments } = useSuspenseQuery(paymentList.query(query))
  const can = usePermissions()
  const list = 'report-payment-entries'
  const columns: Array<ListColumn<Payment, 'at' | 'amount'>> = [
    {
      id: 'number',
      header: t('Đơn hàng // one'),
      value: ({ number }) => number,
      cell: ({ id, number, orderId }) =>
        id !== 0 && can('orders.view') ? (
          <RowLink to="/orders/$orderId" params={{ orderId }}>
            {number}
          </RowLink>
        ) : (
          number
        ),
    },
    {
      id: 'at',
      header: t('Lúc'),
      phone: 'plain',
      sortKey: 'at',
      sortFirst: 'desc',
      className: 'whitespace-nowrap text-muted-foreground',
      value: ({ at }) => new Date(at),
      cell: ({ at }) => at && formatDateTime(at),
    },
    {
      id: 'kind',
      header: t('Loại'),
      phone: 'plain',
      value: ({ amount }) => (amount < 0 ? t('Hoàn') : t('Thu')),
      cell: ({ id, amount }) => id !== 0 && (amount < 0 ? t('Hoàn') : t('Thu')),
    },
    {
      id: 'gateway',
      header: t('Hình thức'),
      phone: 'plain',
      value: ({ gateway }) => gatewayName(gateway),
      cell: ({ gateway }) => gatewayName(gateway),
    },
    {
      id: 'reference',
      header: t('Mã giao dịch'),
      startsHidden: true,
      value: ({ reference }) => reference,
      cell: ({ reference }) => reference,
    },
    moneyColumn('amount', t('Số tiền'), ({ amount }) => amount, {
      sortKey: 'amount',
      phone: 'aside',
    }),
  ]
  return (
    <Layout
      shown={payments}
      exportButton={
        <ExportButton
          list={list}
          columns={columns}
          name={t('thu-hoan')}
          rows={paymentList.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      <ListResults
        list={list}
        data={payments}
        caption={t('Từng lần thu, hoàn')}
        noun={t('lần thu, hoàn // noun')}
        columns={columns}
        rowKey={({ id }) => id}
        sort={query}
        summary={{
          id: 0,
          at: '',
          orderId: 0,
          number: t('Tổng cộng'),
          gateway: '',
          reference: null,
          amount: payments.amount,
        }}
        empty={nothing}
      />
    </Layout>
  )
}
