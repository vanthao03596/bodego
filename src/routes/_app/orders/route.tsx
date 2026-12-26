import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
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
  },
})

export const Route = createFileRoute('/_app/orders')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle('Đơn hàng') }] }),
  component: OrdersLayout,
})

function OrdersLayout() {
  const { state, needs } = Route.useSearch()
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
        placeholder="Mã đơn, tên hoặc số điện thoại"
        filtered={state !== undefined || needs !== undefined}
      >
        <FilterChips
          label="Trạng thái"
          param="state"
          options={orderStates}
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
      </ListToolbar>
      <Outlet />
    </div>
  )
}
