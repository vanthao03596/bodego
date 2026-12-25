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
  head: () => ({ meta: [{ title: pageTitle('Orders') }] }),
  component: OrdersLayout,
})

function OrdersLayout() {
  const { state, needs } = Route.useSearch()
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders"
        actions={
          canEdit && (
            <ButtonLink to="/orders/new" variant="primary">
              <PlusIcon />
              New order
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        placeholder="Number, name or phone"
        filtered={state !== undefined || needs !== undefined}
      >
        <FilterChips
          label="Status"
          param="state"
          options={orderStates}
          labels={orderStateLabels}
          value={state}
        />
        <FilterChips
          label="Needs attention"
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
