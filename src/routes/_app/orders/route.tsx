import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { DateRangeFilter, FilterChips, ListToolbar, SelectFilter } from '../../../components/list'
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
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'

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

function OrdersLayout() {
  const { state, needs, financial, fulfillment, delivery, from, to } = Route.useSearch()
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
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
        placeholder="Tên, SĐT, mã đơn, vận đơn"
        filters={[state, needs, financial, fulfillment, delivery, from ?? to]}
      >
        <FilterChips
          label="Trạng thái"
          param="state"
          // Only links from the overview ask for this one; it isn't worth a chip of its own.
          options={orderStates.filter((option) => option !== 'valid' || state === 'valid')}
          labels={orderStateLabels}
          value={state}
        />
        <FilterChips
          label="Cần xử lý"
          param="needs"
          options={orderNeeds}
          labels={orderNeedLabels}
          value={needs}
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
        <DateRangeFilter label="Ngày đặt" params={{ from: 'from', to: 'to' }} from={from} to={to} />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
