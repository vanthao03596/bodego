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
import { TOTAL, countColumn, moneyColumn } from '../../../features/reports/columns'
import { discountSortKeys } from '../../../features/reports/model'
import type { DiscountRow, DiscountSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatShare, taxName } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('Hiệu quả khuyến mãi')) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: DiscountsReportPage,
})

const tabs = [
  { by: 'code', label: t('Từng mã') },
  { by: 'discount', label: t('Chương trình') },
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

  const name = ({ id, code, title }: DiscountRow) =>
    id === TOTAL ? t('Tổng cộng') : (code ?? title)
  const columns: Array<ListColumn<DiscountRow, DiscountSortKey>> = [
    {
      id: 'name',
      header: by === 'code' ? t('Mã') : t('Chương trình'),
      sortKey: by === 'code' ? 'code' : 'title',
      className: 'min-w-40',
      value:
        by === 'code'
          ? { [t('Mã')]: ({ code }) => code, [t('Chương trình')]: ({ title }) => title }
          : ({ title }) => title,
      cell: (row) => {
        const { discountId, code, title, automatic } = row
        const details = [code && title, automatic && row.id !== TOTAL && t('Tự động')]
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
    countColumn('orders', t('Đơn'), ({ orders }) => orders, { sortKey: 'orders' }),
    moneyColumn('products', t('Giảm tiền hàng'), ({ products }) => products, {
      sortKey: 'products',
      startsHidden: true,
    }),
    moneyColumn('shipping', t('Giảm phí giao'), ({ shipping }) => shipping, {
      sortKey: 'shipping',
      startsHidden: true,
    }),
    moneyColumn('amount', t('Đã giảm'), ({ amount }) => amount, { sortKey: 'amount' }),
    moneyColumn('sales', t('Doanh thu thuần'), ({ sales }) => sales, {
      sortKey: 'sales',
      phone: 'aside',
    }),
    moneyColumn('average', t('Trung bình mỗi đơn'), average),
  ]

  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Hiệu quả khuyến mãi')}
        description={daysText(report.from, report.to)}
        actions={
          // A phone has no room for it, and little use.
          can('export') &&
          !phone && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={t('hieu-qua-khuyen-mai')}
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
              {t('{count} trong {total} đơn', {
                count: formatCount(totals.orders),
                total: formatCount(allOrders),
              })}
            </strong>{' '}
            {t('có khuyến mãi ({share}).', { share: formatShare(totals.orders / allOrders) })}
          </p>
        )}
      </div>
      <ListResults
        list={LIST}
        data={report}
        caption={t('Hiệu quả khuyến mãi')}
        noun={by === 'code' ? t('mã // noun') : t('chương trình // noun')}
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
            title={t('Chưa có khuyến mãi nào được dùng')}
            description={t(
              'Không có đơn hàng nào được giảm giá trong thời gian này với bộ lọc đang chọn.',
            )}
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {t(
          'Tính theo ngày đặt đơn, không tính đơn đã hủy. Số đã giảm là số khách thấy trên đơn. Doanh thu thuần là của các đơn có khuyến mãi đó, sau giảm giá và hàng trả, chưa gồm {tax} và phí giao. Đơn dùng hai khuyến mãi nằm ở cả hai dòng, nhưng chỉ tính một lần trong tổng cộng.',
          { tax: taxName() },
        )}
      </p>
    </div>
  )
}
