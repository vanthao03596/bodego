import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton, useCanExport } from '../../../components/export-button'
import { RowLink, ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { taxDocuments, taxReport } from '../../../features/reports/api'
import { TOTAL, minus, moneyColumn } from '../../../features/reports/columns'
import { taxGroups } from '../../../features/reports/model'
import type { TaxDocument, TaxRow, TaxTotals } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { stepName, subjectHeaders } from '../../../features/reports/subjects'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatDay, fromLocalInput, taxName } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'

const sortKeys = ['at', 'revenue', 'tax', 'total'] as const
type TaxSortKey = (typeof sortKeys)[number]
const { range, from, to, channelId } = periodSearch

const search = createListSearch({
  sortKeys,
  defaultSort: 'at',
  filters: {
    // Months of a year: a book, not a trend.
    range: range.unwrap().unwrap().default('year').catch('year'),
    from,
    to,
    channelId,
    by: z.enum(taxGroups).default('month').catch('month'),
  },
})

export const Route = createFileRoute('/_app/reports/tax')({
  validateSearch: search.schema,
  search: {
    middlewares: [stripSearchParams({ ...search.defaults, range: 'year', by: 'month' })],
  },
  loaderDeps: ({ search: { q: _q, view: _view, ...query } }) => ({ query }),
  loader: async ({ context: { queryClient }, deps: { query } }) => {
    deferQuery(queryClient, allChannelsQuery)
    if (query.by === 'entry') await loadQuery(queryClient, taxDocuments.query(query))
    else await loadQuery(queryClient, taxReport.query(query))
  },
  head: () => ({ meta: [{ title: pageTitle(m.and_sales_ledger({ tax: taxName() })) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: TaxPage,
})

function TaxPage() {
  const { by } = Route.useSearch()
  return by === 'entry' ? <Documents /> : <Sums by={by} />
}

const tabs = [
  { by: 'month', label: m.reports_by_month() },
  { by: 'day', label: m.reports_by_day() },
  { by: 'entry', label: m.reports_each_document() },
] as const

interface LayoutProps {
  shown: { from: string; to: string }
  exportButton: ReactNode
  columnPicker: ReactNode
  children: ReactNode
}

function Layout({ shown, exportButton, columnPicker, children }: LayoutProps) {
  const { by } = Route.useSearch()
  const canExport = useCanExport()
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.and_sales_ledger({ tax: taxName() })}
        description={daysText(shown.from, shown.to)}
        actions={canExport && exportButton}
      />
      <div className="space-y-3">
        <ReportTabs>
          {tabs.map((tab) => (
            <ViewLink
              key={tab.by}
              to="."
              search={(prev) => ({ ...prev, by: tab.by, page: 1 })}
              selected={by === tab.by}
              resetScroll={false}
            >
              {tab.label}
            </ViewLink>
          ))}
        </ReportTabs>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PeriodPicker shown={shown} comparable={false} />
          {columnPicker}
        </div>
      </div>
      {children}
      <div className="max-w-prose space-y-2 text-sm text-muted-foreground">
        <p>{m.reports_sales_count_on_day_goods()}</p>
        <p>{m.reports_other_refunds_is_money_given({ tax: taxName() })}</p>
      </div>
    </div>
  )
}

/** The same for a month, a day and a single document. */
const amounts = <TRow extends TaxTotals>(
  sortable: boolean,
): Array<ListColumn<TRow, TaxSortKey>> => {
  const sorts = (sortKey: TaxSortKey) => (sortable ? { sortKey } : {})
  return [
    moneyColumn('goods', m.goods(), ({ goods }) => goods),
    moneyColumn('shipping', m.reports_shipping_fees(), ({ shipping }) => shipping),
    moneyColumn('returns', m.returned_items(), ({ returns }) => minus(returns)),
    moneyColumn(
      'revenue',
      m.reports_sales_before_tax({ tax: taxName() }),
      ({ revenue }) => revenue,
      {
        ...sorts('revenue'),
        phone: 'aside',
      },
    ),
    moneyColumn('tax', taxName(), ({ tax }) => tax, sorts('tax')),
    moneyColumn('adjustments', m.reports_other_refunds(), ({ adjustments }) => minus(adjustments)),
    moneyColumn(
      'total',
      m.reports_total_with_tax({ tax: taxName() }),
      ({ total }) => total,
      sorts('total'),
    ),
  ]
}

const nothing = (
  <EmptyState title={m.reports_no_sales_yet()} description={m.reports_no_parcel_was_shipped()} />
)

function Sums({ by }: { by: 'month' | 'day' }) {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(taxReport.query(query))
  const list = 'report-tax'
  const name = ({ id, from, to }: TaxRow) => (id === TOTAL ? m.total() : stepName(by, from, to))
  const columns: Array<ListColumn<TaxRow, TaxSortKey>> = [
    {
      id: 'name',
      header: subjectHeaders[by],
      className: 'min-w-32',
      value: name,
      cell: (row) =>
        row.documents === 0 ? (
          name(row)
        ) : (
          <RowLink
            to="/reports/tax"
            search={{ ...query, by: 'entry', page: 1, from: row.from, to: row.to }}
          >
            {name(row)}
          </RowLink>
        ),
    },
    {
      id: 'documents',
      header: m.reports_documents(),
      align: 'right',
      value: ({ documents }) => documents,
      cell: ({ documents }) => formatCount(documents),
    },
    ...amounts<TaxRow>(false),
  ]
  return (
    <Layout
      shown={report}
      exportButton={
        <ExportButton
          list={list}
          columns={columns}
          name={m.filename_sales_and_tax()}
          rows={taxReport.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      <ListResults
        list={list}
        data={report}
        caption={m.and_sales_ledger({ tax: taxName() })}
        columns={columns}
        sort={{ sort: 'at', dir: 'asc' }}
        summary={{
          ...report.totals,
          id: TOTAL,
          from: report.from,
          to: report.to,
          documents: report.documents,
        }}
        paged={false}
        empty={nothing}
      />
    </Layout>
  )
}

const kinds: Record<TaxDocument['kind'], string> = {
  shipment: m.reports_goods_shipped(),
  return: m.reports_return_received(),
  adjustment: m.reports_other_refunds(),
}

function Documents() {
  const { query } = Route.useLoaderDeps()
  const { data: documents } = useSuspenseQuery(taxDocuments.query(query))
  const can = usePermissions()
  const list = 'report-tax-entries'
  const columns: Array<ListColumn<TaxDocument, TaxSortKey>> = [
    {
      id: 'number',
      header: m.reports_document_number(),
      className: 'whitespace-nowrap',
      value: ({ number }) => number,
      cell: ({ id, number, orderId }) =>
        id !== TOTAL && can('orders.view') ? (
          <RowLink to="/orders/$orderId" params={{ orderId }}>
            {number}
          </RowLink>
        ) : (
          number
        ),
    },
    {
      id: 'at',
      header: m.date(),
      phone: 'plain',
      sortKey: 'at',
      className: 'whitespace-nowrap text-muted-foreground',
      value: ({ date }) => fromLocalInput(date),
      cell: ({ date }) => date && formatDay(date),
    },
    {
      id: 'kind',
      header: m.reports_description(),
      phone: 'plain',
      className: 'whitespace-nowrap',
      value: ({ kind }) => kinds[kind],
      cell: ({ id, kind }) => (id === TOTAL ? null : kinds[kind]),
    },
    ...amounts<TaxDocument>(true),
  ]
  return (
    <Layout
      shown={documents}
      exportButton={
        <ExportButton
          list={list}
          columns={columns}
          name={m.filename_sales_ledger()}
          rows={taxDocuments.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      <ListResults
        list={list}
        data={documents}
        caption={m.reports_each_document()}
        noun={m.noun_document}
        columns={columns}
        sort={query}
        summary={{
          ...documents.totals,
          id: TOTAL,
          date: '',
          kind: 'shipment',
          number: m.total(),
          orderId: 0,
        }}
        empty={nothing}
      />
    </Layout>
  )
}
