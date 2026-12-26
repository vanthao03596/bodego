import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { ChoiceField } from '../../../components/form-fields'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  discountMethodLabels,
  discountMethods,
  discountSortKeys,
  discountStatusLabels,
  discountStatuses,
} from '../../../features/discounts/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'

const search = createListSearch({
  sortKeys: discountSortKeys,
  defaultSort: 'startsAt',
  defaultDir: 'desc',
  filters: {
    status: z.array(z.enum(discountStatuses)).default([]).catch([]),
    method: z.enum(discountMethods).optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/discounts')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, status: [] })] },
  head: () => ({ meta: [{ title: pageTitle('Khuyến mãi') }] }),
  component: DiscountsLayout,
})

function DiscountsLayout() {
  const { status, method } = Route.useSearch()
  const navigate = Route.useNavigate()
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Khuyến mãi"
        actions={
          canEdit && (
            <ButtonLink to="/discounts/new" variant="primary">
              <PlusIcon />
              Thêm khuyến mãi
            </ButtonLink>
          )
        }
      />
      <ListToolbar placeholder="Tên hoặc mã" filtered={status.length > 0 || method !== undefined}>
        <ChoiceField
          label="Cách áp dụng"
          options={discountMethods}
          labels={discountMethodLabels}
          value={method}
          emptyLabel="Tất cả"
          onValueChange={(next) =>
            navigate({
              search: (prev) => ({ ...prev, method: next, page: 1 }),
              resetScroll: false,
            })
          }
        />
        <FilterChips
          label="Trạng thái"
          param="status"
          options={discountStatuses}
          labels={discountStatusLabels}
          value={status}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
