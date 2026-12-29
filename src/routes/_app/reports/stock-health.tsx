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
import { allCategoriesQuery } from '../../../features/categories/api'
import { allLocationsQuery } from '../../../features/inventory/api'
import { variantName } from '../../../features/products/model'
import { stockHealth } from '../../../features/reports/api'
import { countColumn, moneyColumn, ownVariant } from '../../../features/reports/columns'
import { stockHealthGroups, stockHealthSortKeys } from '../../../features/reports/model'
import type { StockHealthRow, StockHealthSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { allows } from '../../../lib/auth/session'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatDate } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'
import { StockFilters } from './-components/stock-filters'
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('Hàng sắp hết và tồn lâu')) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: StockHealthPage,
})

const count = (
  id: StockHealthSortKey & keyof StockHealthRow,
  header: string,
  value: (row: StockHealthRow) => number,
  more?: Partial<ListColumn<StockHealthRow, StockHealthSortKey>>,
) =>
  countColumn<StockHealthRow, StockHealthSortKey>(id, header, value, {
    sortKey: id,
    ...more,
  })

const explanations = {
  low: t('Hàng đang bán đã hết, hoặc sẽ hết trong 14 ngày nếu bán đều như 30 ngày qua.'),
  idle: t('Hàng còn để bán mà 60 ngày qua không ai đặt, và cũng không nhập thêm.'),
  all: t('Mọi mặt hàng có theo dõi tồn kho, trừ sản phẩm đã lưu trữ.'),
}

function StockHealthPage() {
  const { reportQueryOptions } = Route.useRouteContext()
  const { data: report } = useSuspenseQuery(reportQueryOptions)
  const { group, sort, dir } = Route.useSearch()
  const can = usePermissions()
  const phone = useIsPhone()
  const costs = can('costs.view')
  const { value, unknownCost } = report.groups[group]

  // The most money first.
  const largest = { sort: costs ? 'value' : 'onHand', dir: 'desc' } as const
  const tabs = [
    { group: 'low', label: t('Sắp hết'), order: { sort: 'daysLeft', dir: 'asc' } },
    { group: 'idle', label: t('Tồn lâu'), order: largest },
    { group: 'all', label: t('Tất cả'), order: largest },
  ] as const
  const columns: Array<ListColumn<StockHealthRow, StockHealthSortKey>> = [
    {
      id: 'name',
      header: t('Sản phẩm // one'),
      sortKey: 'name',
      className: 'min-w-40',
      value: {
        [t('Sản phẩm // one')]: ({ name }) => name,
        [t('Phân loại')]: ({ variant }) => ownVariant(variant),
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
    count('available', t('Có thể bán'), ({ available }) => available, {
      cell: ({ available }) => (
        <span className={available <= 0 ? 'text-danger' : undefined}>{formatCount(available)}</span>
      ),
    }),
    count('sold', t('Bán 30 ngày qua'), ({ sold }) => sold),
    countColumn('daysLeft', t('Đủ bán'), ({ daysLeft }) => daysLeft, {
      sortKey: 'daysLeft',
      sortFirst: 'asc',
      phone: 'aside',
      value: { [t('Đủ bán (ngày)')]: ({ daysLeft }) => daysLeft },
      cell: ({ daysLeft }) =>
        daysLeft === null ? '–' : t('{count} ngày', { count: formatCount(daysLeft) }),
    }),
    count('incoming', t('Sắp về'), ({ incoming }) => incoming),
    {
      id: 'lastSoldAt',
      header: t('Đặt gần nhất'),
      sortKey: 'lastSoldAt',
      className: 'whitespace-nowrap',
      value: ({ lastSoldAt }) => lastSoldAt && new Date(lastSoldAt),
      cell: ({ lastSoldAt }) =>
        lastSoldAt ? (
          formatDate(lastSoldAt)
        ) : (
          <span className="text-muted-foreground">{t('Chưa ai đặt')}</span>
        ),
    },
    count('onHand', t('Tồn thực tế'), ({ onHand }) => onHand),
    ...(costs
      ? [
          moneyColumn<StockHealthRow, StockHealthSortKey>(
            'value',
            t('Vốn trong kho'),
            (row) => row.value,
            { sortKey: 'value' },
          ),
        ]
      : []),
  ]

  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Hàng sắp hết và tồn lâu')}
        description={t('Tính đến bây giờ')}
        actions={
          // A phone has no room for it, and little use.
          can('export') &&
          !phone && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={
                { low: t('hang-sap-het'), idle: t('hang-ton-lau'), all: t('suc-ban-ton-kho') }[
                  group
                ]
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
              {t('Vốn trong kho:')}{' '}
              <strong className="font-semibold text-foreground tabular-nums">
                {formatMoney(value)}
              </strong>
              {Boolean(unknownCost) &&
                t(', chưa kể {count} mặt hàng thiếu giá vốn', {
                  count: formatCount(unknownCost ?? 0),
                })}
              .
            </>
          )}
        </p>
      </div>
      <ListResults
        list={LIST}
        data={report}
        caption={t('Hàng sắp hết và tồn lâu')}
        noun={t('mặt hàng // noun')}
        columns={columns}
        rowKey={({ id }) => id}
        sort={{ sort, dir }}
        empty={
          <EmptyState
            title={t('Không có mặt hàng nào')}
            description={t('Không có mặt hàng nào trong nhóm này với bộ lọc đang chọn.')}
          />
        }
      />
    </div>
  )
}
