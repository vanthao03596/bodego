import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { allChannelsQuery } from '../../../features/channels/api'
import {
  orderCountsQuery,
  orderStaffQuery,
  ordersResource,
  useGatewayName,
} from '../../../features/orders/api'
import { AddLink } from '../../../components/links'
import {
  DateRangeFilter,
  FilterChips,
  ListToolbar,
  RecordFilter,
  SelectFilter,
} from '../../../components/list'
import type { AppliedFilter } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  deliveryLabels,
  deliveryStatuses,
  financialLabels,
  financialStatuses,
  fulfillmentLabels,
  fulfillmentStatuses,
  orderNeedLabels,
  orderNeeds,
  orderSortKeys,
  orderStateLabels,
  orderStates,
} from '../../../features/orders/model'
import type { DeliveryStatus, OrderNeed } from '../../../features/orders/model'
import { GatewayFilter } from '../../../features/orders/gateway-filter'
import { useCan } from '../../../lib/auth/auth'
import { formatDay } from '../../../lib/format'
import { useOpenView } from '../../../lib/list-settings'
import { createListSearch } from '../../../lib/crud/list-search'
import { useOrderColumns } from './-components/columns'
import { useReportFilters } from './-components/report-filters'
import { m } from '../../../lib/text'

const search = createListSearch({
  sortKeys: orderSortKeys,
  defaultSort: 'createdAt',
  defaultDir: 'desc',
  filters: {
    state: z.enum(orderStates).optional().catch(undefined),
    needs: z.enum(orderNeeds).optional().catch(undefined),
    financial: z.enum(financialStatuses).optional().catch(undefined),
    fulfillment: z.enum(fulfillmentStatuses).optional().catch(undefined),
    delivery: z.enum(deliveryStatuses).optional().catch(undefined),
    gateway: z.string().max(40).optional().catch(undefined),
    channelId: z.number().int().positive().optional().catch(undefined),
    staffId: z.number().int().positive().optional().catch(undefined),
    // Only the reports link to these: the orders behind a row.
    productId: z.number().int().positive().optional().catch(undefined),
    variantId: z.number().int().positive().optional().catch(undefined),
    categoryId: z.number().int().positive().optional().catch(undefined),
    customerId: z.number().int().positive().optional().catch(undefined),
    city: z.string().max(100).optional().catch(undefined),
    from: z.iso.date().optional().catch(undefined),
    to: z.iso.date().optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/orders')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle(m.orders()) }] }),
  component: OrdersLayout,
})

/** "01/12/2026 đến 25/12/2026". A link can hold only one of the two days. */
function describeDays(from: string | undefined, to: string | undefined) {
  if (from === to && from) return formatDay(from)
  if (!from) return m.up_to({ price: formatDay(to ?? '') })
  return to
    ? m.from_to({ from: formatDay(from), to: formatDay(to) })
    : m.orders_from({ from: formatDay(from) })
}

function OrdersLayout() {
  const { state, needs, financial, fulfillment, delivery, gateway, channelId, staffId, from, to } =
    Route.useSearch()
  const canEdit = useCan('orders.edit')
  const columns = useOrderColumns()
  const gatewayName = useGatewayName()
  const { data: channels } = useQuery(allChannelsQuery)
  const { data: staff } = useQuery(orderStaffQuery)
  const { data: counts } = useQuery(orderCountsQuery)

  const tabs: Array<{
    label: string
    search: { needs?: OrderNeed; delivery?: DeliveryStatus }
    count?: number
  }> = [
    { label: m.all(), search: {} },
    { label: orderNeedLabels.shipping, search: { needs: 'shipping' }, count: counts?.shipping },
    { label: orderNeedLabels.payment, search: { needs: 'payment' }, count: counts?.payment },
    {
      label: deliveryLabels.in_transit,
      search: { delivery: 'in_transit' },
      count: counts?.inTransit,
    },
    { label: orderNeedLabels.refund, search: { needs: 'refund' }, count: counts?.refund },
    { label: orderNeedLabels.return, search: { needs: 'return' }, count: counts?.return },
  ]
  const saved = useOpenView('orders')
  const tab =
    tabs.find(({ search: view }) =>
      needs ? view.needs === needs : delivery !== undefined && view.delivery === delivery,
    ) ?? tabs[0]
  const views = tabs.map((one) => ({ ...one, selected: one === tab }))

  // The open tab already says what its own filter does. Under one of the person's own, all show.
  const open = saved ? tabs[0] : tab
  const applied: Array<AppliedFilter> = []
  if (needs && needs !== open.search.needs) {
    applied.push({ label: m.to_do(), value: orderNeedLabels[needs], params: ['needs'] })
  }
  if (state) {
    applied.push({ label: m.status(), value: orderStateLabels[state], params: ['state'] })
  }
  if (financial) {
    applied.push({
      label: m.orders_payment(),
      value: financialLabels[financial],
      params: ['financial'],
    })
  }
  if (gateway) {
    applied.push({
      label: m.reports_ways_to_pay(),
      value: gatewayName(gateway),
      params: ['gateway'],
    })
  }
  if (fulfillment) {
    applied.push({
      label: m.orders_shipping(),
      value: fulfillmentLabels[fulfillment],
      params: ['fulfillment'],
    })
  }
  if (delivery && !open.search.delivery) {
    applied.push({
      label: m.orders_delivery(),
      value: deliveryLabels[delivery],
      params: ['delivery'],
    })
  }
  if (channelId) {
    applied.push({
      label: m.channel_short(),
      value:
        channels?.items.find(({ id }) => id === channelId)?.name ??
        m.orders_no_id({ id: channelId }),
      params: ['channelId'],
    })
  }
  if (staffId) {
    applied.push({
      label: m.orders_created_by(),
      value: staff?.items.find(({ id }) => id === staffId)?.name ?? m.orders_no_id({ id: staffId }),
      params: ['staffId'],
    })
  }
  applied.push(...useReportFilters())
  if (from ?? to) {
    applied.push({ label: m.ordered_on(), value: describeDays(from, to), params: ['from', 'to'] })
  }

  return (
    <div className="space-y-page">
      <PageHeader
        title={m.orders()}
        actions={canEdit && <AddLink to="/orders/new">{m.create_order()}</AddLink>}
      />
      <ListToolbar
        list="orders"
        columns={columns}
        file={{ name: m.filename_orders(), rows: ordersResource.api.export }}
        tabs={{ label: m.orders_by_what_they_need(), views }}
        placeholder={m.orders_name_phone_order_tracking()}
        view={open.search}
        more={{
          applied,
          fields: (
            <>
              <FilterChips
                label={m.status()}
                param="state"
                // Only links from the overview ask for this one; it isn't worth a chip of its own.
                options={orderStates.filter((option) => option !== 'valid' || state === 'valid')}
                labels={orderStateLabels}
                value={state}
              />
              <SelectFilter
                label={m.orders_payment()}
                param="financial"
                options={financialStatuses}
                labels={financialLabels}
                value={financial}
              />
              <GatewayFilter label={m.reports_ways_to_pay()} value={gateway} />
              <SelectFilter
                label={m.orders_shipping()}
                param="fulfillment"
                options={fulfillmentStatuses}
                labels={fulfillmentLabels}
                value={fulfillment}
              />
              <SelectFilter
                label={m.orders_delivery()}
                param="delivery"
                options={deliveryStatuses}
                labels={deliveryLabels}
                value={delivery}
              />
              <RecordFilter
                label={m.sales_channel()}
                emptyLabel={m.all()}
                param="channelId"
                options={channels?.items ?? []}
                value={channelId}
              />
              {staff && (staff.items.length > 0 || staffId !== undefined) && (
                <RecordFilter
                  label={m.orders_created_by()}
                  emptyLabel={m.all()}
                  param="staffId"
                  options={staff.items}
                  value={staffId}
                />
              )}
              <DateRangeFilter label={m.ordered_on()} from={from} to={to} />
            </>
          ),
        }}
      />
      <Outlet />
    </div>
  )
}
