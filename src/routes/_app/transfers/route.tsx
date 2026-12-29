import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { AddLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  transferSortKeys,
  transferStatusLabels,
  transferStatuses,
} from '../../../features/transfers/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { transfersResource } from '../../../features/transfers/api'
import { columns } from './-components/columns'
import { m } from '../../../lib/text'

const search = createListSearch({
  sortKeys: transferSortKeys,
  defaultSort: 'createdAt',
  defaultDir: 'desc',
  filters: { status: z.enum(transferStatuses).optional().catch(undefined) },
})

export const Route = createFileRoute('/_app/transfers')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams(search.defaults)] },
  head: () => ({ meta: [{ title: pageTitle(m.transfers()) }] }),
  component: TransfersLayout,
})

function TransfersLayout() {
  const { status } = Route.useSearch()
  const canEdit = useCan('inventory.transfer')
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.transfers()}
        description={m.transfers_goods_on_their_way()}
        actions={canEdit && <AddLink to="/transfers/new">{m.transfers_create_transfer()}</AddLink>}
      />
      <ListToolbar
        list="transfers"
        columns={columns}
        file={{ name: m.filename_transfers(), rows: transfersResource.api.export }}
        placeholder={m.transfers_reference_location_or_supplier()}
        filters={[status]}
      >
        <FilterChips
          label={m.status()}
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
