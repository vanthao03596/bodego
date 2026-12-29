import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton } from '../../../components/export-button'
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
import { countColumn, moneyColumn, ownVariant } from '../../../features/reports/columns'
import { stockSortKeys } from '../../../features/reports/model'
import type { StockRow, StockSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { StockFilters } from './-components/stock-filters'
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('Xuất nhập tồn')) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: StockReportPage,
})

function units(
  id: StockSortKey,
  header: string,
  value: (row: StockRow) => number,
  more?: Partial<ListColumn<StockRow, StockSortKey>>,
) {
  return countColumn<StockRow, StockSortKey>(id, header, value, {
    sortKey: id,
    ...more,
  })
}

function StockReportPage() {
  const { reportQueryOptions } = Route.useRouteContext()
  const { data: report } = useSuspenseQuery(reportQueryOptions)
  const { by, sort, dir } = Route.useSearch()
  const { data: locations } = useQuery(allLocationsQuery)
  const can = usePermissions()
  const phone = useIsPhone()
  const { totals } = report

  const columns: Array<ListColumn<StockRow, StockSortKey>> = [
    {
      id: 'name',
      header: by === 'item' ? t('Sản phẩm // one') : t('Địa điểm // one'),
      sortKey: 'name',
      className: 'min-w-40',
      value:
        by === 'item'
          ? {
              [t('Sản phẩm // one')]: ({ name }) => name,
              [t('Phân loại')]: ({ variant }) => ownVariant(variant),
              SKU: ({ sku }) => sku,
            }
          : ({ name }) => name,
      cell: (row) => <StockName row={row} by={by} />,
    },
    units('opening', t('Tồn đầu kỳ'), ({ opening }) => opening),
    units('in', t('Nhập'), (row) => row.in),
    units('out', t('Xuất'), ({ out }) => out),
    units('closing', t('Tồn cuối kỳ'), ({ closing }) => closing, { phone: 'aside' }),
    // Why it came and went, for those who ask.
    units('received', t('Mua vào'), ({ received }) => received, { startsHidden: true }),
    units('returned', t('Khách trả'), ({ returned }) => returned, { startsHidden: true }),
    units('shipped', t('Giao khách'), ({ shipped }) => shipped, { startsHidden: true }),
    units('transferred', t('Chuyển kho'), ({ transferred }) => transferred, { startsHidden: true }),
    units('adjusted', t('Điều chỉnh'), ({ adjusted }) => adjusted, { startsHidden: true }),
    ...(can('costs.view')
      ? [
          moneyColumn<StockRow, StockSortKey>(
            'value',
            t('Giá trị cuối kỳ'),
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
        title={t('Xuất nhập tồn')}
        description={daysText(report.from, report.to)}
        actions={
          // A phone has no room for it, and little use.
          can('export') &&
          !phone && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={t('xuat-nhap-ton')}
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
              {t('Sản phẩm // one')}
            </ViewLink>
            <ViewLink
              to="."
              search={(prev) => ({ ...prev, by: 'location', page: 1 })}
              selected={by === 'location'}
              resetScroll={false}
            >
              {t('Địa điểm // one')}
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
        caption={t('Xuất nhập tồn')}
        noun={by === 'item' ? t('mặt hàng // noun') : t('địa điểm // noun')}
        columns={columns}
        rowKey={({ id }) => id}
        sort={{ sort, dir }}
        summary={{ ...totals, id: TOTAL, name: '', variant: null, sku: null }}
        empty={
          <EmptyState
            title={t('Không có hàng nào')}
            description={t(
              'Không có mặt hàng nào còn tồn hay ra vào kho trong thời gian này với bộ lọc đang chọn.',
            )}
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        {t(
          'Tồn là hàng đang nằm trong kho, kể cả hàng chờ giao và hàng để riêng. Hàng đang trên đường giữa hai địa điểm không thuộc bên nào cho đến khi nhận. Bật thêm cột Mua vào, Khách trả, Giao khách, Chuyển kho và Điều chỉnh để xem vì sao hàng ra vào.',
        )}
        {totals.value !== null &&
          ` ${t('Giá trị tính theo giá vốn vào cuối kỳ. Khi nhận hàng từ đơn nhập, giá vốn được tính lại theo bình quân.')}`}
        {Boolean(totals.unknownCost) &&
          ` ${t('{count} mặt hàng chưa có giá vốn nên không nằm trong giá trị.', { count: formatCount(totals.unknownCost ?? 0) })}`}
      </p>
    </div>
  )
}

/** Opens the history of an item, or the items of a location. */
function StockName({ row, by }: { row: StockRow; by: 'item' | 'location' }) {
  const shown = Route.useSearch()
  if (row.id === TOTAL) return t('Tổng cộng')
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
