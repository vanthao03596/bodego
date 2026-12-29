import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { RecordField } from '../../../components/form-fields'
import { FilterChips, ListToolbar } from '../../../components/list'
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
  const navigate = Route.useNavigate()
  const { data: groups } = useQuery(allGroupsQuery)
  const canEdit = useCan('customers.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Khách hàng')}
        actions={
          canEdit && (
            <ButtonLink to="/customers/new" variant="primary">
              <PlusIcon />
              {t('Thêm khách hàng')}
            </ButtonLink>
          )
        }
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
        <RecordField
          label={t('Nhóm')}
          emptyLabel={t('Tất cả nhóm')}
          options={groups?.items ?? []}
          value={groupId}
          onValueChange={(id) =>
            navigate({
              search: (prev) => ({ ...prev, groupId: id ?? undefined, page: 1 }),
              resetScroll: false,
            })
          }
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
