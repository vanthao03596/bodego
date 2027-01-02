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
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodDefaults, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { discountReport } from '../../../features/reports/api'
import { TOTAL, countColumn, moneyColumn } from '../../../features/reports/columns'
import { discountSortKeys } from '../../../features/reports/model'
import type { DiscountRow, DiscountSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { counted, formatShare, taxName } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'

const LIST = 'report-discounts'

const search = createListSearch({
  sortKeys: discountSortKeys,
  defaultSort: 'sales',
  defaultDir: 'desc',
  filters: {
    ...periodSearch,
    by: z.enum(['code', 'discount']).default('code').catch('code'),
  },
})

export const Route = createFileRoute('/_app/reports/discounts')({
  validateSearch: search.schema,
  search: {
    middlewares: [stripSearchParams({ ...search.defaults, ...periodDefaults, by: 'code' })],
  },
  loaderDeps: ({ search: { q: _q, view: _view, ...query } }) => ({ query }),
  loader: async ({ context: { queryClient }, deps: { query } }) => {
    deferQuery(queryClient, allChannelsQuery)
    await loadQuery(queryClient, discountReport.query(query))
  },
  head: () => ({ meta: [{ title: pageTitle(m.discount_results()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: DiscountsReportPage,
})

const tabs = [
  { by: 'code', label: m.reports_each_code() },
  { by: 'discount', label: m.reports_discount() },
] as const

const discount = ({ manual, title }: DiscountRow) =>
  manual ? m.reports_taken_off_by({ staff: title || m.staff_member() }) : title

const average = ({ sales, orders }: DiscountRow) =>
  orders === 0 ? null : Math.round(sales / orders)

function DiscountsReportPage() {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(discountReport.query(query))
  const { by, sort, dir } = query
  const { totals, allOrders } = report
  const can = usePermissions()
  const canExport = useCanExport()

  const name = (row: DiscountRow) => (row.id === TOTAL ? m.total() : (row.code ?? discount(row)))
  const columns: Array<ListColumn<DiscountRow, DiscountSortKey>> = [
    {
      id: 'name',
      header: by === 'code' ? m.code() : m.reports_discount(),
      sortKey: by === 'code' ? 'code' : 'title',
      className: 'min-w-40',
      value:
        by === 'code'
          ? { [m.code()]: ({ code }) => code, [m.reports_discount()]: discount }
          : discount,
      cell: (row) => {
        const { discountId, code, title, automatic } = row
        const details = [code && title, automatic && row.id !== TOTAL && m.automatic()]
        return (
          <>
            {discountId !== null && can('discounts.view') ? (
              <RowLink to="/discounts/$discountId" params={{ discountId }}>
                {name(row)}
              </RowLink>
            ) : (
              name(row)
            )}
            <span className="block text-muted-foreground">{details.filter(Boolean).join('')}</span>
          </>
        )
      },
    },
    countColumn('orders', m.reports_orders(), ({ orders }) => orders, { sortKey: 'orders' }),
    moneyColumn('products', m.reports_off_goods(), ({ products }) => products, {
      sortKey: 'products',
      startsHidden: true,
    }),
    moneyColumn('shipping', m.reports_off_shipping(), ({ shipping }) => shipping, {
      sortKey: 'shipping',
      startsHidden: true,
    }),
    moneyColumn('amount', m.reports_discounted(), ({ amount }) => amount, { sortKey: 'amount' }),
    moneyColumn('sales', m.net_sales(), ({ sales }) => sales, {
      sortKey: 'sales',
      phone: 'aside',
    }),
    moneyColumn('average', m.reports_average_per_order(), average),
  ]

  return (
    <div className="space-y-page">
      <PageHeader
        title={m.discount_results()}
        description={daysText(report.from, report.to)}
        actions={
          canExport && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={m.filename_discount_results()}
              rows={discountReport.export}
            />
          )
        }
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
          <PeriodPicker shown={report} comparable={false} />
          <ColumnPicker list={LIST} columns={columns} />
        </div>
        {allOrders > 0 && (
          <p className="text-sm">
            <strong className="font-semibold tabular-nums">
              {m.reports_of_orders({ count: counted(totals.orders), total: counted(allOrders) })}
            </strong>{' '}
            {m.reports_had_discount({ share: formatShare(totals.orders / allOrders) })}
          </p>
        )}
      </div>
      <ListResults
        list={LIST}
        data={report}
        caption={m.discount_results()}
        noun={by === 'code' ? m.noun_code : m.noun_discount_program}
        columns={columns}
        sort={{ sort, dir }}
        summary={{
          ...totals,
          id: TOTAL,
          discountId: null,
          title: '',
          code: null,
          automatic: false,
          manual: false,
        }}
        empty={
          <EmptyState
            title={m.reports_no_discount_has_been_used()}
            description={m.reports_no_order_had_discount()}
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {m.reports_by_day_of_order_without({ tax: taxName() })}
      </p>
    </div>
  )
}
