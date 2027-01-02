import { useSuspenseQuery } from '@tanstack/react-query'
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
import { allLocationsQuery } from '../../../features/inventory/api'
import { DaysLeft } from '../../../features/inventory/days-left'
import { variantName } from '../../../features/products/model'
import { stockHealth } from '../../../features/reports/api'
import { moneyColumn, ownVariant, sortedCount } from '../../../features/reports/columns'
import { stockHealthGroups, stockHealthSortKeys } from '../../../features/reports/model'
import type { StockHealthRow, StockHealthSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import { createListSearch } from '../../../lib/crud/list-search'
import { counted, formatCount, formatDate } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { StockFilters } from './-components/stock-filters'
import { m } from '../../../lib/text'

const LIST = 'report-stock-health'

const search = createListSearch({
  sortKeys: stockHealthSortKeys,
  // What runs out first.
  defaultSort: 'daysLeft',
  filters: {
    group: z.enum(stockHealthGroups).default('low').catch('low'),
    locationId: z.number().int().positive().optional().catch(undefined),
    categoryId: z.number().int().positive().optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/reports/stock-health')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, group: 'low' })] },
  loaderDeps: ({ search: { view: _view, ...query } }) => ({ query }),
  context: ({ deps: { query }, context: { auth } }) => ({
    reportQueryOptions: stockHealth.query(
      // Someone's link can sort by what this person may not see.
      query.sort === 'value' && !allows(auth.getUser(), 'costs.view')
        ? { ...query, sort: 'onHand' }
        : query,
    ),
  }),
  loader: async ({ context: { queryClient, reportQueryOptions } }) => {
    deferQuery(queryClient, allLocationsQuery)
    deferQuery(queryClient, allCategoriesQuery)
    await loadQuery(queryClient, reportQueryOptions)
  },
  head: () => ({ meta: [{ title: pageTitle(m.reports_low_and_slow_stock()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: StockHealthPage,
})

const explanations = {
  low: m.reports_active_products_that_are_out(),
  idle: m.reports_items_on_hand_that_nobody(),
  all: m.reports_every_item_with_its_stock(),
}

function StockHealthPage() {
  const { reportQueryOptions } = Route.useRouteContext()
  const { data: report } = useSuspenseQuery(reportQueryOptions)
  const { group, sort, dir } = Route.useSearch()
  const can = usePermissions()
  const canExport = useCanExport()
  const costs = can('costs.view')
  const { value, unknownCost } = report.groups[group]

  // The most money first.
  const largest = { sort: costs ? 'value' : 'onHand', dir: 'desc' } as const
  const tabs = [
    { group: 'low', label: m.reports_running_low(), order: { sort: 'daysLeft', dir: 'asc' } },
    { group: 'idle', label: m.reports_slow(), order: largest },
    { group: 'all', label: m.all(), order: largest },
  ] as const
  const columns: Array<ListColumn<StockHealthRow, StockHealthSortKey>> = [
    {
      id: 'name',
      header: m.product(),
      sortKey: 'name',
      className: 'min-w-40',
      value: {
        [m.product()]: ({ name }) => name,
        [m.option_values()]: ({ variant }) => ownVariant(variant),
        SKU: ({ sku }) => sku,
      },
      cell: (row) => (
        <>
          <RowLink to="/inventory/$itemId" params={{ itemId: row.id }}>
            {variantName(row.name, row.variant)}
          </RowLink>
          {row.sku && <span className="block text-muted-foreground">{row.sku}</span>}
        </>
      ),
    },
    sortedCount('available', m.available(), ({ available }) => available, {
      cell: ({ available }) => (
        <span className={available <= 0 ? 'text-danger' : undefined}>{formatCount(available)}</span>
      ),
    }),
    sortedCount('sold', m.reports_sold_in_30_days(), ({ sold }) => sold),
    sortedCount('daysLeft', m.lasts(), ({ daysLeft }) => daysLeft, {
      sortFirst: 'asc',
      phone: 'aside',
      value: { [m.reports_lasts_days()]: ({ daysLeft }) => daysLeft },
      cell: ({ daysLeft }) => <DaysLeft days={daysLeft} />,
    }),
    sortedCount('incoming', m.incoming(), ({ incoming }) => incoming),
    {
      id: 'lastSoldAt',
      header: m.reports_last_ordered(),
      sortKey: 'lastSoldAt',
      className: 'whitespace-nowrap',
      value: ({ lastSoldAt }) => lastSoldAt && new Date(lastSoldAt),
      cell: ({ lastSoldAt }) =>
        lastSoldAt ? (
          formatDate(lastSoldAt)
        ) : (
          <span className="text-muted-foreground">{m.reports_never_ordered()}</span>
        ),
    },
    sortedCount('onHand', m.in_stock(), ({ onHand }) => onHand),
    ...(costs
      ? [
          moneyColumn<StockHealthRow, StockHealthSortKey>(
            'value',
            m.reports_cost_of_stock(),
            (row) => row.value,
            { sortKey: 'value' },
          ),
        ]
      : []),
  ]

  return (
    <div className="space-y-page">
      <PageHeader
        title={m.reports_low_and_slow_stock()}
        description={m.reports_as_of_now()}
        actions={
          canExport && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={
                {
                  low: m.filename_low_stock(),
                  idle: m.filename_slow_stock(),
                  all: m.filename_stock_health(),
                }[group]
              }
              rows={stockHealth.export}
            />
          )
        }
      />
      <div className="space-y-3">
        <ReportTabs>
          {tabs.map((tab) => (
            <ViewLink
              key={tab.group}
              to="."
              search={(prev) => ({ ...prev, ...tab.order, group: tab.group, page: 1 })}
              selected={group === tab.group}
              resetScroll={false}
            >
              {tab.label}
              <span className="rounded-full bg-muted px-1.5 text-xs leading-5 text-muted-foreground tabular-nums">
                {formatCount(report.groups[tab.group].items)}
              </span>
            </ViewLink>
          ))}
        </ReportTabs>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-wrap items-end gap-2 [&>*>[data-slot=field-label]]:sr-only">
            <StockFilters />
          </div>
          <ColumnPicker list={LIST} columns={columns} />
        </div>
        <p className="text-sm text-muted-foreground">
          {explanations[group]}
          {value !== null && group !== 'low' && (
            <>
              {' '}
              {m.reports_cost_of_stock_colon()}{' '}
              <strong className="font-semibold text-foreground tabular-nums">
                {formatMoney(value)}
              </strong>
              {Boolean(unknownCost) &&
                m.reports_without_items({ count: counted(unknownCost ?? 0) })}
              .
            </>
          )}
        </p>
      </div>
      <ListResults
        list={LIST}
        data={report}
        caption={m.reports_low_and_slow_stock()}
        noun={m.noun_item}
        columns={columns}
        sort={{ sort, dir }}
        empty={<EmptyState title={m.no_items()} description={m.reports_no_items_in_this_group()} />}
      />
    </div>
  )
}
