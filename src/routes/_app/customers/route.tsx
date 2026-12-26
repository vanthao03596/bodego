import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { SelectField } from '../../../components/form-fields'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allGroupsQuery } from '../../../features/customers/api'
import {
  customerSortKeys,
  customerStateLabels,
  customerStates,
} from '../../../features/customers/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'

const search = createListSearch({
  sortKeys: customerSortKeys,
  defaultSort: 'createdAt',
  defaultDir: 'desc',
  filters: {
    state: z.array(z.enum(customerStates)).default([]).catch([]),
    groupId: z.number().int().positive().optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/customers')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, state: [] })] },
  loader: ({ context }) => deferQuery(context.queryClient, allGroupsQuery),
  head: () => ({ meta: [{ title: pageTitle('Customers') }] }),
  component: CustomersLayout,
})

function CustomersLayout() {
  const { state, groupId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: groups } = useQuery(allGroupsQuery)
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        actions={
          canEdit && (
            <ButtonLink to="/customers/new" variant="primary">
              <PlusIcon />
              New customer
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        placeholder="Name, email or phone"
        filtered={state.length > 0 || groupId !== undefined}
      >
        <FilterChips
          label="Account"
          param="state"
          options={customerStates}
          labels={customerStateLabels}
          value={state}
        />
        <SelectField
          label="Group"
          value={groupId ?? ''}
          onChange={(event) =>
            navigate({
              search: (prev) => ({
                ...prev,
                groupId: Number(event.target.value) || undefined,
                page: 1,
              }),
              resetScroll: false,
            })
          }
        >
          <option value="">Any</option>
          {groups?.items.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </SelectField>
      </ListToolbar>
      <Outlet />
    </div>
  )
}
