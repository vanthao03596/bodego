import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  transferSortKeys,
  transferStatusLabels,
  transferStatuses,
} from '../../../features/transfers/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'

const search = createListSearch({
  sortKeys: transferSortKeys,
  defaultSort: 'createdAt',
  defaultDir: 'desc',
  filters: { status: z.enum(transferStatuses).optional().catch(undefined) },
})

export const Route = createFileRoute('/_app/transfers')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle('Transfers') }] }),
  component: TransfersLayout,
})

function TransfersLayout() {
  const { status } = Route.useSearch()
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Transfers"
        description="Stock on its way from a supplier, or from one location to another."
        actions={
          canEdit && (
            <ButtonLink to="/transfers/new" variant="primary">
              <PlusIcon />
              New transfer
            </ButtonLink>
          )
        }
      />
      <ListToolbar placeholder="Reference or location" filtered={status !== undefined}>
        <FilterChips
          label="Status"
          param="status"
          options={transferStatuses}
          labels={transferStatusLabels}
          value={status}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
