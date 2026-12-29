import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { AddLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { suppliersResource } from '../../../features/suppliers/api'
import { supplierSortKeys } from '../../../features/suppliers/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { columns } from './-components/columns'
import { m } from '../../../lib/text'

const activeOptions = ['true', 'false'] as const
const search = createListSearch({
  sortKeys: supplierSortKeys,
  defaultSort: 'name',
  filters: { active: z.enum(activeOptions).optional().catch(undefined) },
})

export const Route = createFileRoute('/_app/suppliers')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle(m.suppliers()) }] }),
  component: SuppliersLayout,
})

function SuppliersLayout() {
  const { active } = Route.useSearch()
  const canEdit = useCan('purchases.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.suppliers()}
        actions={canEdit && <AddLink to="/suppliers/new">{m.suppliers_add_supplier()}</AddLink>}
      />
      <ListToolbar
        list="suppliers"
        columns={columns}
        file={{ name: m.filename_suppliers(), rows: suppliersResource.api.export }}
        placeholder={m.suppliers_name_contact_person_phone_number()}
        filters={[active]}
      >
        <FilterChips
          label={m.status()}
          param="active"
          options={activeOptions}
          labels={{ true: m.active(), false: m.suppliers_no_longer_used() }}
          value={active}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
