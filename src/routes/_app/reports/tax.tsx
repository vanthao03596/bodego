import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton } from '../../../components/export-button'
import { RowLink, ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { taxDocuments, taxReport } from '../../../features/reports/api'
import { TOTAL, minus, moneyColumn, monthText } from '../../../features/reports/columns'
import { taxGroups } from '../../../features/reports/model'
import type { TaxDocument, TaxRow, TaxTotals } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatDay, fromLocalInput, taxName } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('{tax} và sổ doanh thu', { tax: taxName() })) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: TaxPage,
})

function TaxPage() {
  const { by } = Route.useSearch()
  return by === 'entry' ? <Documents /> : <Sums by={by} />
}

const tabs = [
  { by: 'month', label: t('Theo tháng') },
  { by: 'day', label: t('Theo ngày') },
  { by: 'entry', label: t('Từng chứng từ') },
] as const

interface LayoutProps {
  shown: { from: string; to: string }
  exportButton: ReactNode
  columnPicker: ReactNode
  children: ReactNode
}

function Layout({ shown, exportButton, columnPicker, children }: LayoutProps) {
  const { by } = Route.useSearch()
  const can = usePermissions()
  const phone = useIsPhone()
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('{tax} và sổ doanh thu', { tax: taxName() })}
        description={daysText(shown.from, shown.to)}
        // A phone has no room for it, and little use.
        actions={can('export') && !phone && exportButton}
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
        <p>
          {t(
            'Doanh thu ghi vào ngày gửi hàng đi, dù khách đã trả tiền hay chưa. Hàng trả được trừ vào ngày shop nhận lại, nên tháng đã qua không tự đổi. Phí giao ghi cùng kiện hàng đầu tiên. Đơn chưa gửi hoặc đã hủy không có trong sổ.',
          )}
        </p>
        <p>
          {t(
            'Cột Hoàn thêm là tiền hoàn ngoài tiền hàng, như đền bù hay phí giao; số âm là phí shop giữ lại. Phần này chưa tách {tax}, hãy hỏi kế toán trước khi kê khai.',
            { tax: taxName() },
          )}
        </p>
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
    moneyColumn('goods', t('Tiền hàng'), ({ goods }) => goods),
    moneyColumn('shipping', t('Phí giao'), ({ shipping }) => shipping),
    moneyColumn('returns', t('Hàng trả'), ({ returns }) => minus(returns)),
    moneyColumn(
      'revenue',
      t('Doanh thu chưa {tax}', { tax: taxName() }),
      ({ revenue }) => revenue,
      {
        ...sorts('revenue'),
        phone: 'aside',
      },
    ),
    moneyColumn('tax', taxName(), ({ tax }) => tax, sorts('tax')),
    moneyColumn('adjustments', t('Hoàn thêm'), ({ adjustments }) => minus(adjustments)),
    moneyColumn(
      'total',
      t('Tổng có {tax}', { tax: taxName() }),
      ({ total }) => total,
      sorts('total'),
    ),
  ]
}

const nothing = (
  <EmptyState
    title={t('Chưa có doanh thu')}
    description={t('Không có kiện hàng nào được gửi đi hay trả lại trong thời gian này.')}
  />
)

function Sums({ by }: { by: 'month' | 'day' }) {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(taxReport.query(query))
  const list = 'report-tax'
  const name = ({ id, ...row }: TaxRow) => {
    if (id === TOTAL) return t('Tổng cộng')
    return by === 'month' ? monthText(row.from, row.to) : daysText(row.from, row.to)
  }
  const columns: Array<ListColumn<TaxRow, TaxSortKey>> = [
    {
      id: 'name',
      header: by === 'month' ? t('Tháng') : t('Ngày // a unit'),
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
      header: t('Chứng từ'),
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
          name={t('doanh-thu-vat')}
          rows={taxReport.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      <ListResults
        list={list}
        data={report}
        caption={t('{tax} và sổ doanh thu', { tax: taxName() })}
        noun=""
        columns={columns}
        rowKey={({ id }) => id}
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
  shipment: t('Gửi hàng // in the ledger'),
  return: t('Nhận hàng trả'),
  adjustment: t('Hoàn thêm'),
}

function Documents() {
  const { query } = Route.useLoaderDeps()
  const { data: documents } = useSuspenseQuery(taxDocuments.query(query))
  const can = usePermissions()
  const list = 'report-tax-entries'
  const columns: Array<ListColumn<TaxDocument, TaxSortKey>> = [
    {
      id: 'number',
      header: t('Số chứng từ'),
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
      header: t('Ngày'),
      phone: 'plain',
      sortKey: 'at',
      className: 'whitespace-nowrap text-muted-foreground',
      value: ({ date }) => fromLocalInput(date),
      cell: ({ date }) => date && formatDay(date),
    },
    {
      id: 'kind',
      header: t('Diễn giải'),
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
          name={t('so-doanh-thu')}
          rows={taxDocuments.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      <ListResults
        list={list}
        data={documents}
        caption={t('Từng chứng từ')}
        noun={t('chứng từ // noun')}
        columns={columns}
        rowKey={({ id }) => id}
        sort={query}
        summary={{
          ...documents.totals,
          id: TOTAL,
          date: '',
          kind: 'shipment',
          number: t('Tổng cộng'),
          orderId: 0,
        }}
        empty={nothing}
      />
    </Layout>
  )
}
