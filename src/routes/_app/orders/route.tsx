import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { allChannelsQuery } from '../../../features/channels/api'
import { orderCountsQuery, orderStaffQuery, ordersResource } from '../../../features/orders/api'
import { RecordField } from '../../../components/form-fields'
import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { DateRangeFilter, FilterChips, ListToolbar, SelectFilter } from '../../../components/list'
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
import { useCan } from '../../../lib/auth/auth'
import { formatDate } from '../../../lib/format'
import { useOpenView } from '../../../lib/list-settings'
import { createListSearch } from '../../../lib/crud/list-search'
import { useOrderColumns } from './-components/columns'
import { useReportFilters } from './-components/report-filters'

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
  head: () => ({ meta: [{ title: pageTitle('Đơn hàng') }] }),
  component: OrdersLayout,
})

/** "01/12/2026 đến 25/12/2026". A link can hold only one of the two days. */
function describeDays(from: string | undefined, to: string | undefined) {
  const day = (key: string) => formatDate(`${key}T00:00`)
  if (from === to && from) return day(from)
  if (!from) return `đến ${day(to ?? '')}`
  return to ? `${day(from)} đến ${day(to)}` : `từ ${day(from)}`
}

function OrdersLayout() {
  const { state, needs, financial, fulfillment, delivery, channelId, staffId, from, to } =
    Route.useSearch()
  const canEdit = useCan('orders.edit')
  const columns = useOrderColumns()
  const navigate = Route.useNavigate()
  const { data: channels } = useQuery(allChannelsQuery)
  const { data: staff } = useQuery(orderStaffQuery)
  const { data: counts } = useQuery(orderCountsQuery)

  const tabs: Array<{
    label: string
    search: { needs?: OrderNeed; delivery?: DeliveryStatus }
    count?: number
  }> = [
    { label: 'Tất cả', search: {} },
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
  if (saved && needs) {
    applied.push({ label: 'Việc cần làm', value: orderNeedLabels[needs], params: ['needs'] })
  }
  if (state) {
    applied.push({ label: 'Trạng thái', value: orderStateLabels[state], params: ['state'] })
  }
  if (financial) {
    applied.push({ label: 'Thanh toán', value: financialLabels[financial], params: ['financial'] })
  }
  if (fulfillment) {
    applied.push({
      label: 'Gửi hàng',
      value: fulfillmentLabels[fulfillment],
      params: ['fulfillment'],
    })
  }
  if (delivery && !open.search.delivery) {
    applied.push({
      label: 'Giao đến khách',
      value: deliveryLabels[delivery],
      params: ['delivery'],
    })
  }
  if (channelId) {
    applied.push({
      label: 'Kênh',
      value: channels?.items.find(({ id }) => id === channelId)?.name ?? `số ${channelId}`,
      params: ['channelId'],
    })
  }
  if (staffId) {
    applied.push({
      label: 'Nhân viên tạo',
      value: staff?.items.find(({ id }) => id === staffId)?.name ?? `số ${staffId}`,
      params: ['staffId'],
    })
  }
  applied.push(...useReportFilters())
  if (from ?? to) {
    applied.push({ label: 'Ngày đặt', value: describeDays(from, to), params: ['from', 'to'] })
  }

  return (
    <div className="space-y-page">
      <PageHeader
        title="Đơn hàng"
        actions={
          canEdit && (
            <ButtonLink to="/orders/new" variant="primary">
              <PlusIcon />
              Tạo đơn hàng
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        list="orders"
        columns={columns}
        file={{ name: 'don-hang', rows: ordersResource.api.export }}
        tabs={{ label: 'Đơn hàng theo việc cần làm', views }}
        placeholder="Tên, SĐT, mã đơn, vận đơn"
        view={open.search}
        more={{
          applied,
          fields: (
            <>
              <FilterChips
                label="Trạng thái"
                param="state"
                // Only links from the overview ask for this one; it isn't worth a chip of its own.
                options={orderStates.filter((option) => option !== 'valid' || state === 'valid')}
                labels={orderStateLabels}
                value={state}
              />
              <SelectFilter
                label="Thanh toán"
                param="financial"
                options={financialStatuses}
                labels={financialLabels}
                value={financial}
              />
              <SelectFilter
                label="Gửi hàng"
                param="fulfillment"
                options={fulfillmentStatuses}
                labels={fulfillmentLabels}
                value={fulfillment}
              />
              <SelectFilter
                label="Giao đến khách"
                param="delivery"
                options={deliveryStatuses}
                labels={deliveryLabels}
                value={delivery}
              />
              <RecordField
                label="Kênh bán hàng"
                emptyLabel="Tất cả"
                options={channels?.items ?? []}
                value={channelId}
                onValueChange={(id) =>
                  void navigate({
                    search: (prev) => ({ ...prev, channelId: id ?? undefined, page: 1 }),
                    resetScroll: false,
                  })
                }
              />
              {staff && (staff.items.length > 0 || staffId !== undefined) && (
                <RecordField
                  label="Nhân viên tạo"
                  emptyLabel="Tất cả"
                  options={staff.items}
                  value={staffId}
                  onValueChange={(id) =>
                    void navigate({
                      search: (prev) => ({ ...prev, staffId: id ?? undefined, page: 1 }),
                      resetScroll: false,
                    })
                  }
                />
              )}
              <DateRangeFilter
                label="Ngày đặt"
                params={{ from: 'from', to: 'to' }}
                from={from}
                to={to}
              />
            </>
          ),
        }}
      />
      <Outlet />
    </div>
  )
}
