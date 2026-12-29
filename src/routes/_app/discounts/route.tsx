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
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { discountsResource } from '../../../features/discounts/api'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('Khuyến mãi')) }] }),
  component: DiscountsLayout,
})

function DiscountsLayout() {
  const { status, method } = Route.useSearch()
  const navigate = Route.useNavigate()
  const canEdit = useCan('discounts.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Khuyến mãi')}
        actions={
          canEdit && (
            <ButtonLink to="/discounts/new" variant="primary">
              <PlusIcon />
              {t('Thêm khuyến mãi')}
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        list="discounts"
        columns={columns}
        file={{ name: t('khuyen-mai'), rows: discountsResource.api.export }}
        placeholder={t('Tên hoặc mã')}
        filters={[status, method]}
      >
        <ChoiceField
          label={t('Cách áp dụng')}
          options={discountMethods}
          labels={discountMethodLabels}
          value={method}
          emptyLabel={t('Mọi cách áp dụng')}
          onValueChange={(next) =>
            navigate({
              search: (prev) => ({ ...prev, method: next, page: 1 }),
              resetScroll: false,
            })
          }
        />
        <FilterChips
          label={t('Trạng thái')}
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
