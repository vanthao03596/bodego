import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton, useCanExport } from '../../../components/export-button'
import { RowLink, ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { daysText, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { allLocationsQuery } from '../../../features/inventory/api'
import { variantName } from '../../../features/products/model'
import { stockReport } from '../../../features/reports/api'
import { moneyColumn, ownVariant, sortedCount } from '../../../features/reports/columns'
import { stockSortKeys } from '../../../features/reports/model'
import type { StockRow, StockSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import { createListSearch } from '../../../lib/crud/list-search'
import { counted } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { StockFilters } from './-components/stock-filters'
import { m } from '../../../lib/text'

const LIST = 'report-stock'
/** Items count from 1. */
const TOTAL = 0
const { range, from, to } = periodSearch

const search = createListSearch({
  sortKeys: stockSortKeys,
  defaultSort: 'name',
  filters: {
    // Stock is counted by the month.
    range: range.unwrap().unwrap().default('month').catch('month'),
    from,
    to,
    by: z.enum(['item', 'location']).default('item').catch('item'),
    locationId: z.number().int().positive().optional().catch(undefined),
    categoryId: z.number().int().positive().optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/reports/stock')({
  validateSearch: search.schema,
  search: {
    middlewares: [stripSearchParams({ ...search.defaults, range: 'month', by: 'item' })],
  },
  loaderDeps: ({ search: { view: _view, ...query } }) => ({ query }),
  context: ({ deps: { query }, context: { auth } }) => ({
    reportQueryOptions: stockReport.query(
      // Someone's link can sort by what this person may not see.
      query.sort === 'value' && !allows(auth.getUser(), 'costs.view')
        ? { ...query, sort: 'name' }
        : query,
    ),
  }),
  loader: async ({ context: { queryClient, reportQueryOptions } }) => {
    deferQuery(queryClient, allLocationsQuery)
    deferQuery(queryClient, allCategoriesQuery)
    await loadQuery(queryClient, reportQueryOptions)
  },
  head: () => ({ meta: [{ title: pageTitle(m.stock_movements()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: StockReportPage,
})

function StockReportPage() {
  const { reportQueryOptions } = Route.useRouteContext()
  const { data: report } = useSuspenseQuery(reportQueryOptions)
  const { by, sort, dir } = Route.useSearch()
  const { data: locations } = useQuery(allLocationsQuery)
  const can = usePermissions()
  const canExport = useCanExport()
  const { totals } = report

  const columns: Array<ListColumn<StockRow, StockSortKey>> = [
    {
      id: 'name',
      header: by === 'item' ? m.product() : m.location(),
      sortKey: 'name',
      className: 'min-w-40',
      value:
        by === 'item'
          ? {
              [m.product()]: ({ name }) => name,
              [m.option_values()]: ({ variant }) => ownVariant(variant),
              SKU: ({ sku }) => sku,
            }
          : ({ name }) => name,
      cell: (row) => <StockName row={row} by={by} />,
    },
    sortedCount('opening', m.reports_opening_stock(), ({ opening }) => opening),
    sortedCount('in', m.reports_in(), (row) => row.in),
    sortedCount('out', m.reports_out(), ({ out }) => out),
    sortedCount('closing', m.reports_closing_stock(), ({ closing }) => closing, { phone: 'aside' }),
    // Why it came and went, for those who ask.
    sortedCount('received', m.reports_bought(), ({ received }) => received, { startsHidden: true }),
    sortedCount('returned', m.reports_returned(), ({ returned }) => returned, {
      startsHidden: true,
    }),
    sortedCount('shipped', m.reports_shipped(), ({ shipped }) => shipped, { startsHidden: true }),
    sortedCount('transferred', m.transfers(), ({ transferred }) => transferred, {
      startsHidden: true,
    }),
    sortedCount('adjusted', m.reports_adjusted(), ({ adjusted }) => adjusted, {
      startsHidden: true,
    }),
    ...(can('costs.view')
      ? [
          moneyColumn<StockRow, StockSortKey>(
            'value',
            m.reports_closing_value(),
            // Not known is not the same as worth nothing.
            ({ id, value, unknownCost }) =>
              by === 'item' && id !== TOTAL && unknownCost ? null : value,
            { sortKey: 'value' },
          ),
        ]
      : []),
  ]

  return (
    <div className="space-y-page">
      <PageHeader
        title={m.stock_movements()}
        description={daysText(report.from, report.to)}
        actions={
          canExport && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={m.filename_stock_movements()}
              rows={stockReport.export}
            />
          )
        }
      />
      <div className="space-y-3">
        {((locations && locations.items.length > 1) || by === 'location') && (
          <ReportTabs>
            <ViewLink
              to="."
              search={(prev) => ({ ...prev, by: 'item', page: 1 })}
              selected={by === 'item'}
              resetScroll={false}
            >
              {m.product()}
            </ViewLink>
            <ViewLink
              to="."
              search={(prev) => ({ ...prev, by: 'location', page: 1 })}
              selected={by === 'location'}
              resetScroll={false}
            >
              {m.location()}
            </ViewLink>
          </ReportTabs>
        )}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PeriodPicker shown={report} comparable={false} channels={false}>
            <StockFilters />
          </PeriodPicker>
          <ColumnPicker list={LIST} columns={columns} />
        </div>
      </div>
      <ListResults
        list={LIST}
        data={report}
        caption={m.stock_movements()}
        noun={by === 'item' ? m.noun_item : m.noun_location}
        columns={columns}
        sort={{ sort, dir }}
        summary={{ ...totals, id: TOTAL, name: '', variant: null, sku: null }}
        empty={
          <EmptyState title={m.reports_no_items()} description={m.reports_no_item_was_in_stock()} />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {m.reports_stock_is_whats_physically_there()}
        {totals.value !== null && ` ${m.reports_value_uses_cost_at_end()}`}
        {Boolean(totals.unknownCost) &&
          ` ${m.reports_items_have_no_cost({ count: counted(totals.unknownCost ?? 0) })}`}
      </p>
    </div>
  )
}

/** Opens the history of an item, or the items of a location. */
function StockName({ row, by }: { row: StockRow; by: 'item' | 'location' }) {
  const shown = Route.useSearch()
  if (row.id === TOTAL) return m.total()
  if (by === 'location') {
    return (
      <RowLink to="/reports/stock" search={{ ...shown, by: 'item', locationId: row.id, page: 1 }}>
        {row.name}
      </RowLink>
    )
  }
  return (
    <>
      <RowLink to="/inventory/$itemId" params={{ itemId: row.id }}>
        {variantName(row.name, row.variant ?? '')}
      </RowLink>
      {row.sku && <span className="block text-muted-foreground">{row.sku}</span>}
    </>
  )
}
