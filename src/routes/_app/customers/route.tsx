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
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('Khách hàng')) }] }),
  component: CustomersLayout,
})

function CustomersLayout() {
  const { state, groupId } = Route.useSearch()
  const { data: groups } = useQuery(allGroupsQuery)
  const canEdit = useCan('customers.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Khách hàng')}
        actions={canEdit && <AddLink to="/customers/new">{t('Thêm khách hàng')}</AddLink>}
      />
      <ListToolbar
        list="customers"
        columns={columns}
        file={{ name: t('khach-hang'), rows: customersResource.api.export }}
        placeholder={t('Tên, email hoặc số điện thoại')}
        filters={[state, groupId]}
      >
        <FilterChips
          label={t('Tài khoản')}
          param="state"
          options={customerStates}
          labels={customerStateLabels}
          value={state}
        />
        <RecordFilter
          label={t('Nhóm')}
          emptyLabel={t('Tất cả nhóm')}
          param="groupId"
          options={groups?.items ?? []}
          value={groupId}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
