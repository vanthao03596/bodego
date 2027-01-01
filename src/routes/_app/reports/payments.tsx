import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { z } from 'zod'

import { ColumnChart } from '../../../components/column-chart'
import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton, useCanExport } from '../../../components/export-button'
import { RowLink, ViewLink } from '../../../components/links'
import { ListResults, SelectFilter } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { Card, CardHeader, EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodDefaults, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { gatewaysQuery, useGatewayName } from '../../../features/orders/api'
import { gatewayLabels, gateways } from '../../../features/orders/model'
import { paymentList, paymentReport } from '../../../features/reports/api'
import { Change, TOTAL, minus, moneyColumn } from '../../../features/reports/columns'
import { paymentGroups } from '../../../features/reports/model'
import type { Payment, PaymentReport, PaymentRow, SalesUnit } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { stepName, subjectHeaders } from '../../../features/reports/subjects'
import { UnitSegments } from '../../../features/reports/unit-segments'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatDateTime, formatDayShort, taxName } from '../../../lib/format'
import { amountCell, formatMoney, formatMoneyCompact } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'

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
    deferQuery(queryClient, gatewaysQuery)
    if (query.by === 'entry') await loadQuery(queryClient, paymentList.query(query))
    else await loadQuery(queryClient, paymentReport.query(query))
  },
  head: () => ({ meta: [{ title: pageTitle(m.payments_received()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: PaymentsPage,
})

function PaymentsPage() {
  const { by } = Route.useSearch()
  return by === 'entry' ? <Entries /> : <Sums by={by} />
}

interface LayoutProps {
  shown: { from: string; to: string; previousFrom?: string; previousTo?: string }
  exportButton: ReactNode
  columnPicker: ReactNode
  children: ReactNode
}

function Layout({ shown, exportButton, columnPicker, children }: LayoutProps) {
  const { by, gateway } = Route.useSearch()
  const { from, to, previousFrom, previousTo } = shown
  const canExport = useCanExport()
  const gatewayName = useGatewayName()
  const known: ReadonlyArray<string> = gateways
  const labels: Record<string, string> = gatewayLabels
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.payments_received()}
        description={
          previousFrom && previousTo
            ? m.compared_with({
                days: daysText(from, to),
                before: daysText(previousFrom, previousTo),
              })
            : daysText(from, to)
        }
        actions={canExport && exportButton}
      />
      <div className="space-y-3">
        <ReportTabs>
          <ViewLink
            to="."
            search={(prev) => ({ ...prev, by: 'day', page: 1 })}
            selected={by !== 'gateway' && by !== 'entry'}
            resetScroll={false}
          >
            {m.reports_time()}
          </ViewLink>
          <ViewLink
            to="."
            search={(prev) => ({ ...prev, by: 'gateway', page: 1 })}
            selected={by === 'gateway'}
            resetScroll={false}
          >
            {m.reports_way_to_pay()}
          </ViewLink>
          <ViewLink
            to="."
            search={(prev) => ({ ...prev, by: 'entry', page: 1 })}
            selected={by === 'entry'}
            resetScroll={false}
          >
            {m.reports_each_payment_and_refund()}
          </ViewLink>
        </ReportTabs>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PeriodPicker shown={shown} comparable={by !== 'entry'}>
            <SelectFilter
              label={m.reports_way_to_pay()}
              emptyLabel={m.reports_all_ways_to_pay()}
              param="gateway"
              options={gateway && !known.includes(gateway) ? [...known, gateway] : known}
              labels={gateway ? { ...labels, [gateway]: gatewayName(gateway) } : labels}
              value={gateway}
            />
          </PeriodPicker>
          {columnPicker}
        </div>
      </div>
      {children}
      <p className="max-w-prose text-sm text-muted-foreground">
        {m.reports_by_day_money_was_recorded({ tax: taxName() })}
      </p>
    </div>
  )
}

const nothing = (
  <EmptyState title={m.reports_no_payments_yet()} description={m.reports_no_payment_or_refund()} />
)

function Sums({ by }: { by: SalesUnit | 'gateway' }) {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(paymentReport.query(query))
  const gatewayName = useGatewayName()
  const { totals } = report
  const list = 'report-payments'

  const rowName = ({ id, from, to }: PaymentRow) => {
    if (id === TOTAL) return m.total()
    return by === 'gateway' ? gatewayName(id) : stepName(by, from ?? '', to ?? '')
  }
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
      header: by === 'gateway' ? m.paid_by() : subjectHeaders[by],
      className: 'min-w-32',
      value: rowName,
      cell: (row) => {
        const link = entriesOf(row)
        return link ? <RowLink {...link}>{rowName(row)}</RowLink> : rowName(row)
      },
    },
    {
      id: 'payments',
      header: m.reports_times(),
      align: 'right',
      value: ({ payments }) => payments,
      cell: ({ payments }) => formatCount(payments),
    },
    moneyColumn('collected', m.reports_received(), ({ collected }) => collected),
    moneyColumn('refunded', m.refunded(), ({ refunded }) => minus(refunded)),
    moneyColumn('net', m.reports_net_received(), ({ net }) => net, { phone: 'aside' }),
    moneyColumn('previousNet', m.reports_change(), ({ previousNet }) => previousNet, {
      value: {
        [m.reports_net_received_in_period_before()]: ({ previousNet }) => amountCell(previousNet),
      },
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
          name={m.filename_payments_received()}
          rows={paymentReport.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      {by !== 'gateway' && <PaymentChart by={by} report={report} entriesOf={entriesOf} />}
      <ListResults
        list={list}
        data={report}
        caption={m.payments_received()}
        columns={columns}
        sort={{ sort: 'at', dir: 'asc' }}
        summary={{ ...totals, id: TOTAL, from: null, to: null, gateway: null }}
        paged={false}
        empty={nothing}
      />
    </Layout>
  )
}

interface PaymentChartProps {
  by: SalesUnit
  report: PaymentReport
  entriesOf: (row: PaymentRow) => { to: '/reports/payments'; search: object } | undefined
}

function PaymentChart({ by, report, entriesOf }: PaymentChartProps) {
  const { compare } = Route.useSearch()
  const title = m.reports_net_received_by({ unit: subjectHeaders[by].toLowerCase() })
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
          label: stepName(by, row.from ?? '', row.to ?? ''),
          axisLabel: formatDayShort(row.from ?? ''),
          value: row.net,
          previous: row.previousNet,
          link: entriesOf(row),
        }))}
        formatValue={formatMoney}
        formatTick={formatMoneyCompact}
      />
    </Card>
  )
}

function Entries() {
  const { query } = Route.useLoaderDeps()
  const { data: payments } = useSuspenseQuery(paymentList.query(query))
  const gatewayName = useGatewayName()
  const can = usePermissions()
  const list = 'report-payment-entries'
  const columns: Array<ListColumn<Payment, 'at' | 'amount'>> = [
    {
      id: 'number',
      header: m.order(),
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
      header: m.when(),
      phone: 'plain',
      sortKey: 'at',
      sortFirst: 'desc',
      className: 'whitespace-nowrap text-muted-foreground',
      value: ({ at }) => new Date(at),
      cell: ({ at }) => at && formatDateTime(at),
    },
    {
      id: 'kind',
      header: m.type(),
      phone: 'plain',
      value: ({ amount }) => (amount < 0 ? m.reports_refund() : m.reports_payment()),
      cell: ({ id, amount }) => id !== 0 && (amount < 0 ? m.reports_refund() : m.reports_payment()),
    },
    {
      id: 'gateway',
      header: m.paid_by(),
      phone: 'plain',
      value: ({ gateway }) => gatewayName(gateway),
      cell: ({ gateway }) => gatewayName(gateway),
    },
    {
      id: 'reference',
      header: m.reports_transaction_number(),
      startsHidden: true,
      value: ({ reference }) => reference,
      cell: ({ reference }) => reference,
    },
    moneyColumn('amount', m.amount(), ({ amount }) => amount, {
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
          name={m.filename_payments_and_refunds()}
          rows={paymentList.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      <ListResults
        list={list}
        data={payments}
        caption={m.reports_each_payment_and_refund()}
        noun={m.noun_payment_or_refund}
        columns={columns}
        sort={query}
        summary={{
          id: 0,
          at: '',
          orderId: 0,
          number: m.total(),
          gateway: '',
          reference: null,
          amount: payments.amount,
        }}
        empty={nothing}
      />
    </Layout>
  )
}
