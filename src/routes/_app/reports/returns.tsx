import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton } from '../../../components/export-button'
import { RecordField } from '../../../components/form-fields'
import { RowLink, SegmentLink, SegmentedControl, ViewLink } from '../../../components/links'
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
import { minus, moneyColumn } from '../../../features/reports/columns'
import {
  isUnit,
  returnGroups,
  returnSortKeys,
  returnSubjects,
  salesUnits,
} from '../../../features/reports/model'
import type { ReturnReasonRow, ReturnRow, ReturnSortKey } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import {
  everything,
  ordersBehind,
  subjectHeaders,
  subjectName,
} from '../../../features/reports/subjects'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatShare } from '../../../lib/format'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'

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
  head: () => ({ meta: [{ title: pageTitle('Hoàn và hủy') }] }),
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
  const { by, categoryId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: categories } = useQuery(allCategoriesQuery)
  const can = usePermissions()
  const phone = useIsPhone()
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
        title="Hoàn và hủy"
        description={`Đơn đặt ${daysText(shown.from, shown.to)}`}
        // A phone has no room for it, and little use.
        actions={can('export') && !phone && exportButton}
      />
      <div className="space-y-3">
        <ReportTabs>
          {returnSubjects.map((subject) => tab(subjectHeaders[subject], subject))}
          {tab('Thời gian', 'week', byTime)}
          {tab('Lý do', 'reason')}
        </ReportTabs>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <PeriodPicker shown={shown} comparable={false}>
            {categories && (categories.items.length > 0 || categoryId !== undefined) && (
              <RecordField
                label="Danh mục"
                emptyLabel="Mọi danh mục"
                options={categories.items}
                value={categoryId}
                onValueChange={(id) =>
                  void navigate({
                    search: (prev) => ({ ...prev, categoryId: id ?? undefined, page: 1 }),
                    resetScroll: false,
                  })
                }
              />
            )}
          </PeriodPicker>
          <div className="flex items-center gap-2">
            {byTime && (
              <SegmentedControl label="Chia theo">
                {salesUnits.map((unit) => (
                  <SegmentLink
                    key={unit}
                    from={Route.fullPath}
                    search={(prev) => ({ ...prev, by: unit })}
                    activeOptions={{ exact: true }}
                    resetScroll={false}
                  >
                    {subjectHeaders[unit]}
                  </SegmentLink>
                ))}
              </SegmentedControl>
            )}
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
  return moneyColumn<ReturnRow, ReturnSortKey>(id, header, (row) => row[id], {
    sortKey: id,
    value: { [header]: (row) => row[id], [`Tỷ lệ ${header.toLowerCase()}`]: rate },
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
  product: 'sản phẩm',
  variant: 'phân loại',
  category: 'danh mục',
  city: 'khu vực',
  channel: 'kênh bán',
}

const nothing = (
  <EmptyState
    title="Chưa có đơn hàng nào"
    description="Không có đơn hàng nào trong thời gian này với bộ lọc đang chọn."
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
    {
      id: 'name',
      header: subjectHeaders[by],
      sortKey: 'name',
      className: 'min-w-40',
      value:
        by === 'variant'
          ? {
              'Sản phẩm': (row) => subjectName(by, row),
              'Phân loại': ({ variant }) => variant,
              SKU: ({ sku }) => sku,
            }
          : (row) => subjectName(by, row),
      cell: (row) => {
        const link =
          row.orders > 0 && can('orders.view')
            ? ordersBehind(row, { by, from, to, channelId, categoryId })
            : undefined
        const name = subjectName(by, row)
        const details = [row.variant, row.sku].filter(Boolean).join(' · ')
        return (
          <>
            {link ? <RowLink {...link}>{name}</RowLink> : name}
            {details && <span className="block text-muted-foreground">{details}</span>}
          </>
        )
      },
    },
    moneyColumn('orders', 'Đơn đặt', ({ orders }) => orders, {
      sortKey: 'orders',
      cell: ({ orders }) => formatCount(orders),
    }),
    rateColumn('cancelled', 'Đã hủy', ({ orders }) => orders),
    rateColumn('refused', 'Không nhận', ({ reached }) => reached),
    rateColumn('returned', 'Trả hoặc đổi', ({ delivered }) => delivered, { phone: 'aside' }),
    rateColumn('exchanged', 'Đổi hàng', ({ returned }) => returned),
    {
      id: 'reason',
      header: 'Lý do trả nhiều nhất',
      value: ({ reason }) => reason && returnReasonName(reason),
      cell: ({ reason }) => reason && returnReasonName(reason),
    },
    moneyColumn('returnedGoods', 'Tiền hàng trả', (row) => minus(row.returnedGoods), {
      sortKey: 'returnedGoods',
    }),
    moneyColumn('cancelledGoods', 'Tiền hàng hủy', (row) => minus(row.cancelledGoods), {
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
        <ExportButton list={list} columns={columns} name="hoan-huy" rows={returnReport.export} />
      }
      columnPicker={<ColumnPicker list={list} columns={columns} />}
    >
      <ListResults
        list={list}
        data={report}
        caption="Hoàn và hủy"
        noun={isUnit(by) ? '' : nouns[by]}
        columns={columns}
        rowKey={({ id }) => id}
        sort={{ sort, dir }}
        summary={{ ...everything, ...report.totals }}
        paged={!isUnit(by)}
        empty={nothing}
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        Tính theo ngày đặt đơn, như trang Tổng quan. Tỷ lệ hủy tính trên đơn đã đặt, tỷ lệ không
        nhận tính trên đơn đã giao tới khách, tỷ lệ trả hoặc đổi tính trên đơn khách đã nhận, và tỷ
        lệ đổi hàng tính trên đơn trả hoặc đổi. Một đơn có nhiều sản phẩm được tính ở từng sản phẩm.
        Tiền hàng chưa gồm VAT. Tiền hàng trả tính khi hàng đã về, gồm cả món bỏ khỏi đơn trước khi
        giao; hàng khách nhận khi đổi nằm trong doanh thu.
      </p>
    </Layout>
  )
}

const kinds: Record<ReturnReasonRow['kind'], string> = {
  cancelled: 'Hủy đơn',
  refused: 'Không nhận hàng',
  returned: 'Trả lấy tiền',
  exchanged: 'Đổi hàng',
}
const reasonName = ({ kind, reason }: ReturnReasonRow) =>
  kind === 'cancelled' ? cancelReasonName(reason) : returnReasonName(reason)

const reasonColumns: Array<ListColumn<ReturnReasonRow, never>> = [
  {
    id: 'reason',
    header: 'Lý do',
    value: reasonName,
    cell: reasonName,
  },
  {
    id: 'kind',
    header: 'Loại',
    phone: 'plain',
    value: ({ kind }) => kinds[kind],
    cell: ({ kind }) => kinds[kind],
  },
  moneyColumn('orders', 'Đơn', ({ orders }) => orders, {
    cell: ({ orders }) => formatCount(orders),
  }),
  moneyColumn('quantity', 'Số món', ({ quantity }) => quantity, {
    cell: ({ quantity }) => formatCount(quantity),
  }),
  moneyColumn('share', 'Tỷ trọng trong loại', ({ quantity, of }) => quantity / of, {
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
          name="ly-do-hoan-huy"
          rows={returnReasonReport.export}
        />
      }
      columnPicker={<ColumnPicker list={list} columns={reasonColumns} />}
    >
      <ListResults
        list={list}
        data={report}
        caption="Lý do hoàn và hủy"
        noun=""
        columns={reasonColumns}
        rowKey={({ kind, reason }) => `${kind} ${reason}`}
        sort={{ sort: 'kind', dir: 'asc' }}
        paged={false}
        empty={
          <EmptyState
            title="Không có đơn nào bị hủy hay trả"
            description="Không có đơn nào bị hủy, không nhận hay trả lại trong thời gian này với bộ lọc đang chọn."
          />
        }
      />
      <p className="max-w-prose text-sm text-muted-foreground">
        Tính theo ngày đặt đơn. Yêu cầu trả hoặc đổi hàng tính ngay khi được ghi nhận, không đợi
        hàng về kho, trừ những yêu cầu đã từ chối hoặc hủy.
      </p>
    </Layout>
  )
}
