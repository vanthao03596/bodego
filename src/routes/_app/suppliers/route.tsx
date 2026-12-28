import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { suppliersResource } from '../../../features/suppliers/api'
import { supplierSortKeys } from '../../../features/suppliers/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { columns } from './-components/columns'
import { t } from '../../../lib/text'

const activeOptions = ['true', 'false'] as const
const search = createListSearch({
  sortKeys: supplierSortKeys,
  defaultSort: 'name',
  filters: { active: z.enum(activeOptions).optional().catch(undefined) },
})

export const Route = createFileRoute('/_app/suppliers')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle(t('Nhà cung cấp')) }] }),
  component: SuppliersLayout,
})

function SuppliersLayout() {
  const { active } = Route.useSearch()
  const canEdit = useCan('purchases.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Nhà cung cấp')}
        actions={
          canEdit && (
            <ButtonLink to="/suppliers/new" variant="primary">
              <PlusIcon />
              {t('Thêm nhà cung cấp')}
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        list="suppliers"
        columns={columns}
        file={{ name: t('nha-cung-cap'), rows: suppliersResource.api.export }}
        placeholder={t('Tên, người liên hệ, số điện thoại hoặc email')}
        filters={[active]}
      >
        <FilterChips
          label={t('Trạng thái')}
          param="active"
          options={activeOptions}
          labels={{ true: t('Đang dùng'), false: t('Ngừng dùng') }}
          value={active}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
