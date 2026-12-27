import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton } from '../../../components/export-button'
import { RowLink, ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { daysText, periodDefaults, periodSearch } from '../../../features/dashboard/model'
import { PeriodPicker } from '../../../features/dashboard/period-picker'
import { discountReport } from '../../../features/reports/api'
import { TOTAL, moneyColumn } from '../../../features/reports/columns'
import { discountSortKeys } from '../../../features/reports/model'
import type { DiscountRow, DiscountSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatShare } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'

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
  head: () => ({ meta: [{ title: pageTitle('Hiệu quả khuyến mãi') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: DiscountsReportPage,
})

const tabs = [
  { by: 'code', label: 'Từng mã' },
  { by: 'discount', label: 'Chương trình' },
] as const

const average = ({ sales, orders }: DiscountRow) =>
  orders === 0 ? null : Math.round(sales / orders)

function DiscountsReportPage() {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(discountReport.query(query))
  const { by, sort, dir } = query
  const { totals, allOrders } = report
  const can = usePermissions()
  const phone = useIsPhone()

  const name = ({ id, code, title }: DiscountRow) => (id === TOTAL ? 'Tổng cộng' : (code ?? title))
  const columns: Array<ListColumn<DiscountRow, DiscountSortKey>> = [
    {
      id: 'name',
      header: by === 'code' ? 'Mã' : 'Chương trình',
      sortKey: by === 'code' ? 'code' : 'title',
      className: 'min-w-40',
      value:
        by === 'code'
          ? { Mã: ({ code }) => code, 'Chương trình': ({ title }) => title }
          : ({ title }) => title,
      cell: (row) => {
        const { discountId, code, title, automatic } = row
        const details = [code && title, automatic && row.id !== TOTAL && 'Tự động']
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
    moneyColumn('orders', 'Đơn', ({ orders }) => orders, {
      sortKey: 'orders',
      cell: ({ orders }) => formatCount(orders),
    }),
    moneyColumn('products', 'Giảm tiền hàng', ({ products }) => products, {
      sortKey: 'products',
      startsHidden: true,
    }),
    moneyColumn('shipping', 'Giảm phí giao', ({ shipping }) => shipping, {
      sortKey: 'shipping',
      startsHidden: true,
    }),
    moneyColumn('amount', 'Đã giảm', ({ amount }) => amount, { sortKey: 'amount' }),
    moneyColumn('sales', 'Doanh thu thuần', ({ sales }) => sales, {
      sortKey: 'sales',
      phone: 'aside',
    }),
    moneyColumn('average', 'Trung bình mỗi đơn', average),
  ]

  return (
    <div className="space-y-page">
      <PageHeader
        title="Hiệu quả khuyến mãi"
        description={daysText(report.from, report.to)}
        actions={
          // A phone has no room for it, and little use.
          can('export') &&
          !phone && (
            <ExportButton
              list={LIST}
              columns={columns}
              name="hieu-qua-khuyen-mai"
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
              {formatCount(totals.orders)} trong {formatCount(allOrders)} đơn
            </strong>{' '}
            có khuyến mãi ({formatShare(totals.orders / allOrders)}).
          </p>
        )}
      </div>
      <ListResults
        list={LIST}
        data={report}
        caption="Hiệu quả khuyến mãi"
        noun={by === 'code' ? 'mã' : 'chương trình'}
        columns={columns}
        rowKey={({ id }) => id}
        sort={{ sort, dir }}
        summary={{
          ...totals,
          id: TOTAL,
          discountId: null,
          title: '',
          code: null,
          automatic: false,
        }}
        empty={
          <EmptyState
            title="Chưa có khuyến mãi nào được dùng"
            description="Không có đơn hàng nào được giảm giá trong thời gian này với bộ lọc đang chọn."
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        Tính theo ngày đặt đơn, không tính đơn đã hủy. Số đã giảm là số khách thấy trên đơn. Doanh
        thu thuần là của các đơn có khuyến mãi đó, sau giảm giá và hàng trả, chưa gồm VAT và phí
        giao. Đơn dùng hai khuyến mãi nằm ở cả hai dòng, nhưng chỉ tính một lần trong tổng cộng.
      </p>
    </div>
  )
}
