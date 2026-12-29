import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { AddLink } from '../../../components/links'
import { FilterChips, ListToolbar, RecordFilter } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allGroupsQuery, customersResource } from '../../../features/customers/api'
import {
  customerSortKeys,
  customerStateLabels,
  customerStates,
} from '../../../features/customers/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'
import { columns } from './-components/columns'
import { m } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(m.customers()) }] }),
  component: CustomersLayout,
})

function CustomersLayout() {
  const { state, groupId } = Route.useSearch()
  const { data: groups } = useQuery(allGroupsQuery)
  const canEdit = useCan('customers.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.customers()}
        actions={canEdit && <AddLink to="/customers/new">{m.customers_add_customer()}</AddLink>}
      />
      <ListToolbar
        list="customers"
        columns={columns}
        file={{ name: m.filename_customers(), rows: customersResource.api.export }}
        placeholder={m.name_email_or_phone_number()}
        filters={[state, groupId]}
      >
        <FilterChips
          label={m.account()}
          param="state"
          options={customerStates}
          labels={customerStateLabels}
          value={state}
        />
        <RecordFilter
          label={m.customers_groups()}
          emptyLabel={m.customers_all_groups()}
          param="groupId"
          options={groups?.items ?? []}
          value={groupId}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
