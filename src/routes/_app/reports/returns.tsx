import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton, useCanExport } from '../../../components/export-button'
import { ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodDefaults, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { cancelReasonName, returnReasonName } from '../../../features/orders/model'
import { returnReasonReport, returnReport } from '../../../features/reports/api'
import { countColumn, minus, moneyColumn } from '../../../features/reports/columns'
import {
  isUnit,
  returnGroups,
  returnSortKeys,
  returnSubjects,
} from '../../../features/reports/model'
import type { ReturnReasonRow, ReturnRow, ReturnSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import {
  everything,
  isUseful,
  ordersBehind,
  subjectColumn,
  subjectHeaders,
} from '../../../features/reports/subjects'
import { UnitSegments } from '../../../features/reports/unit-segments'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatShare, taxName } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { CategoryFilter } from './-components/category-filter'
import { m } from '../../../lib/text'

const search = createListSearch({
  sortKeys: returnSortKeys,
  defaultSort: 'returned',
  defaultDir: 'desc',
  filters: {
    ...periodSearch,
    by: z.enum(returnGroups).default('product').catch('product'),
    categoryId: z.number().int().positive().optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/reports/returns')({
  validateSearch: search.schema,
  search: {
    middlewares: [stripSearchParams({ ...search.defaults, ...periodDefaults, by: 'product' })],
  },
  loaderDeps: ({ search: { q: _q, view: _view, ...query } }) => ({ query }),
  loader: async ({ context: { queryClient }, deps: { query } }) => {
    deferQuery(queryClient, allChannelsQuery)
    deferQuery(queryClient, allCategoriesQuery)
    if (query.by === 'reason') await loadQuery(queryClient, returnReasonReport.query(query))
    else await loadQuery(queryClient, returnReport.query(query))
  },
  head: () => ({ meta: [{ title: pageTitle(m.returns_and_cancellations()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: ReturnsPage,
})

function ReturnsPage() {
  const { by } = Route.useSearch()
  return by === 'reason' ? <Reasons /> : <Rates by={by} />
}

interface LayoutProps {
  shown: { from: string; to: string }
  exportButton: ReactNode
  columnPicker: ReactNode
  children: ReactNode
}

function Layout({ shown, exportButton, columnPicker, children }: LayoutProps) {
  const { by } = Route.useSearch()
  const canExport = useCanExport()
  const byTime = by !== 'reason' && isUnit(by)
  const tab = (label: string, group: typeof by, selected = by === group) => (
    <ViewLink
      key={group}
      to="."
      search={(prev) => ({ ...prev, by: group, page: 1 })}
      selected={selected}
      resetScroll={false}
    >
      {label}
    </ViewLink>
  )
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.returns_and_cancellations()}
        description={m.reports_orders_placed({ days: daysText(shown.from, shown.to) })}
        actions={canExport && exportButton}
      />
      <div className="space-y-3">
        <ReportTabs>
          {returnSubjects.filter(isUseful).map((subject) => tab(subjectHeaders[subject], subject))}
          {tab(m.reports_time(), 'week', byTime)}
          {tab(m.reason(), 'reason')}
        </ReportTabs>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PeriodPicker shown={shown} comparable={false}>
            <CategoryFilter />
          </PeriodPicker>
          <div className="flex items-center gap-2">
            {byTime && <UnitSegments />}
            {columnPicker}
          </div>
        </div>
      </div>
      {children}
    </div>
  )
}

/** "3 (12%)", and both numbers on their own in a file. */
function rateColumn(
  id: 'cancelled' | 'refused' | 'returned' | 'exchanged',
  header: string,
  of: (row: ReturnRow) => number,
  more?: Partial<ListColumn<ReturnRow, ReturnSortKey>>,
) {
  const rate = (row: ReturnRow) => (of(row) === 0 ? null : formatShare(row[id] / of(row)))
  return countColumn<ReturnRow, ReturnSortKey>(id, header, (row) => row[id], {
    sortKey: id,
    value: {
      [header]: (row) => row[id],
      [m.reports_share_name({ name: header.toLowerCase() })]: rate,
    },
    cell: (row) => (
      <>
        {formatCount(row[id])}
        {row[id] > 0 && <span className="text-muted-foreground"> ({rate(row)})</span>}
      </>
    ),
    ...more,
  })
}

const nouns = {
  product: m.noun_product,
  variant: m.noun_variant,
  category: m.noun_category,
  city: m.noun_region,
  channel: m.noun_sales_channel_short,
}

const nothing = (
  <EmptyState
    title={m.reports_no_orders_yet()}
    description={m.reports_no_orders_in_this_period()}
  />
)

function Rates({ by }: { by: Exclude<(typeof returnGroups)[number], 'reason'> }) {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(returnReport.query(query))
  const { from, to } = report
  const { channelId, categoryId, sort, dir } = query
  const can = usePermissions()
  const list = 'report-returns'

  const all: Array<ListColumn<ReturnRow, ReturnSortKey>> = [
    subjectColumn(by, (row) =>
      row.orders > 0 && can('orders.view')
        ? ordersBehind(row, { by, from, to, channelId, categoryId })
        : undefined,
    ),
    countColumn('orders', m.reports_placed(), ({ orders }) => orders, { sortKey: 'orders' }),
    rateColumn('cancelled', m.cancelled(), ({ orders }) => orders),
    rateColumn('refused', m.reports_refused(), ({ reached }) => reached),
    rateColumn('returned', m.reports_returned_or_exchanged(), ({ delivered }) => delivered, {
      phone: 'aside',
    }),
    rateColumn('exchanged', m.reports_exchanged(), ({ returned }) => returned),
    {
      id: 'reason',
      header: m.reports_most_common_reason(),
      value: ({ reason }) => reason && returnReasonName(reason),
      cell: ({ reason }) => reason && returnReasonName(reason),
    },
    moneyColumn('returnedGoods', m.reports_returns(), (row) => minus(row.returnedGoods), {
      sortKey: 'returnedGoods',
    }),
    moneyColumn('cancelledGoods', m.reports_cancelled_goods(), (row) => minus(row.cancelledGoods), {
      sortKey: 'cancelledGoods',
      startsHidden: true,
    }),
  ]
  // Time goes one way.
  const columns = isUnit(by) ? all.map(({ sortKey: _sortKey, ...column }) => column) : all
  return (
    <Layout
      shown={report}
      exportButton={
        <ExportButton
          list={list}
          columns={columns}
          name={m.filename_returns_and_cancellations()}
          rows={returnReport.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      <ListResults
        list={list}
        data={report}
        caption={m.returns_and_cancellations()}
        noun={isUnit(by) ? undefined : nouns[by]}
        columns={columns}
        sort={{ sort, dir }}
        summary={{ ...everything, ...report.totals }}
        paged={!isUnit(by)}
        empty={nothing}
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {m.reports_by_day_of_order_like_overview({ tax: taxName() })}
      </p>
    </Layout>
  )
}

const kinds: Record<ReturnReasonRow['kind'], string> = {
  cancelled: m.reports_cancelled(),
  refused: m.reports_refused_parcel(),
  returned: m.reports_returned_for_refund(),
  exchanged: m.reports_exchanged(),
}
const reasonName = ({ kind, reason }: ReturnReasonRow) =>
  kind === 'cancelled' ? cancelReasonName(reason) : returnReasonName(reason)

const reasonColumns: Array<ListColumn<ReturnReasonRow, never>> = [
  {
    id: 'reason',
    header: m.reason(),
    value: reasonName,
    cell: reasonName,
  },
  {
    id: 'kind',
    header: m.type(),
    phone: 'plain',
    value: ({ kind }) => kinds[kind],
    cell: ({ kind }) => kinds[kind],
  },
  countColumn('orders', m.reports_orders(), ({ orders }) => orders),
  countColumn('quantity', m.reports_items(), ({ quantity }) => quantity),
  countColumn('share', m.reports_share_within_kind(), ({ quantity, of }) => quantity / of, {
    phone: 'aside',
    value: ({ quantity, of }) => formatShare(quantity / of),
    cell: ({ quantity, of }) => formatShare(quantity / of),
  }),
]

function Reasons() {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(returnReasonReport.query(query))
  const list = 'report-return-reasons'
  return (
    <Layout
      shown={report}
      exportButton={
        <ExportButton
          list={list}
          columns={reasonColumns}
          name={m.filename_reasons_for_returns()}
          rows={returnReasonReport.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={reasonColumns} />}
    >
      <ListResults
        list={list}
        data={report}
        caption={m.reports_reasons_for_returns_and_cancellations()}
        columns={reasonColumns}
        sort={{ sort: 'kind', dir: 'asc' }}
        paged={false}
        empty={
          <EmptyState
            title={m.reports_no_order_was_cancelled()}
            description={m.reports_no_order_was_cancelled_refused()}
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">{m.reports_by_day_of_order()}</p>
    </Layout>
  )
}
