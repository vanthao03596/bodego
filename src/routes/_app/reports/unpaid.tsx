import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton } from '../../../components/export-button'
import { RecordField } from '../../../components/form-fields'
import { RowLink, ViewLink } from '../../../components/links'
import { ListResults } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { gatewayName } from '../../../features/orders/model'
import { unpaidReport } from '../../../features/reports/api'
import { moneyColumn } from '../../../features/reports/columns'
import { unpaidGroups } from '../../../features/reports/model'
import type { Unpaid } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { formatCount, formatDate } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { useIsPhone } from '../../../lib/use-is-phone'

const LIST = 'report-unpaid'
const sortKeys = ['createdAt', 'deliveredAt', 'total', 'owed'] as const

const search = createListSearch({
  sortKeys,
  // Who has been waiting the longest.
  defaultSort: 'createdAt',
  filters: {
    group: z.enum(unpaidGroups).optional().catch(undefined),
    channelId: z.number().int().positive().optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/reports/unpaid')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  loaderDeps: ({ search: { q: _q, view: _view, ...query } }) => ({ query }),
  loader: async ({ context: { queryClient }, deps: { query } }) => {
    deferQuery(queryClient, allChannelsQuery)
    await loadQuery(queryClient, unpaidReport.query(query))
  },
  head: () => ({ meta: [{ title: pageTitle('Đơn chưa thu tiền') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: UnpaidPage,
})

const tabs = [
  { group: undefined, key: 'all', label: 'Tất cả' },
  { group: 'delivered', key: 'delivered', label: 'Đã giao, chưa thu' },
  { group: 'week', key: 'week', label: 'Quá 7 ngày' },
  { group: 'month', key: 'month', label: 'Quá 30 ngày' },
] as const

const waiting = (days: number) => (days === 0 ? 'hôm nay' : `đã ${formatCount(days)} ngày`)

function delivery({ delivered, deliveredAt }: Unpaid) {
  if (!delivered) return null
  return deliveredAt ? `Đã giao ${formatDate(deliveredAt)}` : 'Đã giao'
}

function UnpaidPage() {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(unpaidReport.query(query))
  const { data: channels } = useQuery(allChannelsQuery)
  const navigate = Route.useNavigate()
  const can = usePermissions()
  const phone = useIsPhone()
  const { group, channelId } = query

  const orders = can('orders.view')
  const columns: Array<ListColumn<Unpaid, (typeof sortKeys)[number]>> = [
    {
      id: 'number',
      header: 'Đơn hàng',
      value: ({ number }) => number,
      cell: ({ id, number }) =>
        orders ? (
          <RowLink to="/orders/$orderId" params={{ orderId: id }}>
            {number}
          </RowLink>
        ) : (
          number
        ),
    },
    ...(orders
      ? [
          {
            id: 'customer',
            header: 'Khách hàng',
            phone: 'plain',
            value: ({ customer }: Unpaid) => customer,
            cell: ({ customer }: Unpaid) => customer,
          } as const,
        ]
      : []),
    {
      id: 'createdAt',
      header: 'Ngày đặt',
      sortKey: 'createdAt',
      className: 'whitespace-nowrap',
      value: {
        'Ngày đặt': ({ createdAt }) => new Date(createdAt),
        'Số ngày chờ': ({ days }) => days,
      },
      cell: ({ createdAt, days }) => (
        <>
          {formatDate(createdAt)}
          <span className="text-muted-foreground"> · {waiting(days)}</span>
        </>
      ),
    },
    {
      id: 'deliveredAt',
      header: 'Giao hàng',
      sortKey: 'deliveredAt',
      className: 'whitespace-nowrap',
      value: delivery,
      cell: (row) => delivery(row) ?? <span className="text-muted-foreground">Chưa giao</span>,
    },
    {
      id: 'gateway',
      header: 'Cách trả',
      value: ({ gateway }) => gateway && gatewayName(gateway),
      cell: ({ gateway }) => gateway && gatewayName(gateway),
    },
    {
      id: 'channel',
      header: 'Kênh bán',
      startsHidden: true,
      value: ({ channel }) => channel,
      cell: ({ channel }) => channel,
    },
    moneyColumn('total', 'Giá trị đơn', ({ total }) => total, { sortKey: 'total' }),
    moneyColumn('paid', 'Đã trả', ({ paid }) => paid),
    moneyColumn('owed', 'Còn thiếu', ({ owed }) => owed, { sortKey: 'owed', phone: 'aside' }),
  ]

  return (
    <div className="space-y-page">
      <PageHeader
        title="Đơn chưa thu tiền"
        description="Tính đến bây giờ"
        actions={
          // A phone has no room for it, and little use.
          can('export') &&
          !phone && (
            <ExportButton
              list={LIST}
              columns={columns}
              name="don-chua-thu"
              rows={unpaidReport.export}
            />
          )
        }
      />
      <div className="space-y-3">
        <ReportTabs>
          {tabs.map((tab) => (
            <ViewLink
              key={tab.key}
              to="."
              search={(prev) => ({ ...prev, group: tab.group, page: 1 })}
              selected={group === tab.group}
              resetScroll={false}
            >
              {tab.label}
              <span className="rounded-full bg-muted px-1.5 text-xs leading-5 text-muted-foreground tabular-nums">
                {formatCount(report.groups[tab.key].orders)}
              </span>
            </ViewLink>
          ))}
        </ReportTabs>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 [&_[data-slot=field-label]]:sr-only">
            {channels && (channels.items.length > 1 || channelId !== undefined) && (
              <RecordField
                label="Kênh bán hàng"
                emptyLabel="Mọi kênh"
                options={channels.items}
                value={channelId}
                onValueChange={(id) =>
                  void navigate({
                    search: (prev) => ({ ...prev, channelId: id ?? undefined, page: 1 }),
                    resetScroll: false,
                  })
                }
              />
            )}
            <p className="text-sm">
              Còn thiếu{' '}
              <strong className="font-semibold tabular-nums">
                {formatMoney(report.groups[group ?? 'all'].amount)}
              </strong>
            </p>
          </div>
          <ColumnPicker list={LIST} columns={columns} />
        </div>
      </div>
      <ListResults
        list={LIST}
        data={report}
        caption="Đơn chưa thu tiền"
        noun="đơn hàng"
        columns={columns}
        rowKey={({ id }) => id}
        sort={query}
        empty={
          <EmptyState
            title="Không có đơn nào"
            description="Không có đơn nào còn thiếu tiền trong nhóm này."
          />
        }
      />
    </div>
  )
}
