import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ColumnPicker } from '../../../components/column-picker'
import { ExportButton, useCanExport } from '../../../components/export-button'
import { RowLink, ViewLink } from '../../../components/links'
import { ListResults, RecordFilter } from '../../../components/list'
import type { ListColumn } from '../../../components/list'
import { EmptyState, ListSkeleton, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { gatewaysQuery, useGatewayName } from '../../../features/orders/api'
import { fulfillmentBadge } from '../../../features/orders/model'
import { unpaidReport } from '../../../features/reports/api'
import { moneyColumn } from '../../../features/reports/columns'
import { unpaidGroups } from '../../../features/reports/model'
import type { Unpaid } from '../../../features/reports/model'
import { ReportTabs } from '../../../features/reports/report-tabs'
import { usePermissions } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { counted, formatCount, formatDate } from '../../../lib/format'
import { amountCell, formatMoney } from '../../../lib/money'
import { deferQuery, loadQuery } from '../../../lib/route-loading'
import { m } from '../../../lib/text'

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
    deferQuery(queryClient, gatewaysQuery)
    await loadQuery(queryClient, unpaidReport.query(query))
  },
  head: () => ({ meta: [{ title: pageTitle(m.unpaid_orders()) }] }),
  pendingComponent: () => <ListSkeleton />,
  component: UnpaidPage,
})

const tabs = [
  { group: undefined, key: 'all', label: m.all() },
  { group: 'delivered', key: 'delivered', label: m.reports_delivered_not_paid() },
  { group: 'week', key: 'week', label: m.reports_over_7_days() },
  { group: 'month', key: 'month', label: m.reports_over_30_days() },
] as const

const waiting = (days: number) =>
  days === 0 ? m.reports_today() : m.reports_days({ count: counted(days) })

/** When a parcel arrived, or else what the list of orders says. */
function delivery(order: Unpaid) {
  if (!order.delivered) return fulfillmentBadge(order)[0]
  return order.deliveredAt
    ? m.reports_delivered_date({ date: formatDate(order.deliveredAt) })
    : m.reports_delivered()
}

function UnpaidPage() {
  const { query } = Route.useLoaderDeps()
  const { data: report } = useSuspenseQuery(unpaidReport.query(query))
  const { data: channels } = useQuery(allChannelsQuery)
  const gatewayName = useGatewayName()
  const can = usePermissions()
  const canExport = useCanExport()
  const { group, channelId } = query

  const orders = can('orders.view')
  const columns: Array<ListColumn<Unpaid, (typeof sortKeys)[number]>> = [
    {
      id: 'number',
      header: m.order(),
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
            header: m.customer(),
            phone: 'plain',
            value: ({ customer }: Unpaid) => customer,
            cell: ({ customer }: Unpaid) => customer,
          } as const,
        ]
      : []),
    {
      id: 'createdAt',
      header: m.ordered_on(),
      sortKey: 'createdAt',
      className: 'whitespace-nowrap',
      value: {
        [m.ordered_on()]: ({ createdAt }) => new Date(createdAt),
        [m.reports_days_waiting()]: ({ days }) => days,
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
      header: m.delivery(),
      sortKey: 'deliveredAt',
      className: 'whitespace-nowrap',
      value: delivery,
      cell: (row) =>
        row.deliveryStatus ? (
          delivery(row)
        ) : (
          <span className="text-muted-foreground">{delivery(row)}</span>
        ),
    },
    {
      id: 'gateway',
      header: m.reports_ways_to_pay(),
      value: ({ gateway }) => gateway && gatewayName(gateway),
      cell: ({ gateway }) => gateway && gatewayName(gateway),
    },
    {
      id: 'channel',
      header: m.channel(),
      startsHidden: true,
      value: ({ channel }) => channel,
      cell: ({ channel }) => channel,
    },
    moneyColumn('total', m.reports_order_value(), ({ total }) => total, { sortKey: 'total' }),
    moneyColumn('paid', m.paid(), ({ paid }) => paid),
    moneyColumn('owed', m.reports_owed(), ({ owed }) => owed, {
      sortKey: 'owed',
      phone: 'aside',
      value: {
        [m.reports_owed()]: ({ owed }) => amountCell(owed),
        [m.reports_owed_for_arrived()]: ({ arrivedOwed }) => amountCell(arrivedOwed),
      },
      cell: ({ owed, arrivedOwed }) => (
        <>
          {formatMoney(owed)}
          {arrivedOwed > 0 && arrivedOwed < owed && (
            <span className="block text-muted-foreground">
              {m.reports_amount_for_arrived({ amount: formatMoney(arrivedOwed) })}
            </span>
          )}
        </>
      ),
    }),
  ]

  return (
    <div className="space-y-page">
      <PageHeader
        title={m.unpaid_orders()}
        description={m.reports_as_of_now()}
        actions={
          canExport && (
            <ExportButton
              list={LIST}
              columns={columns}
              name={m.filename_unpaid_orders()}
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
              <RecordFilter
                label={m.sales_channel()}
                emptyLabel={m.all_channels()}
                param="channelId"
                options={channels.items}
                value={channelId}
              />
            )}
            <p className="text-sm">
              {m.reports_owed()}{' '}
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
        caption={m.unpaid_orders()}
        noun={m.noun_order}
        columns={columns}
        sort={query}
        empty={
          <EmptyState
            title={m.reports_no_orders()}
            description={m.reports_no_order_in_this_group()}
          />
        }
      />
    </div>
  )
}
