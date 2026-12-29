import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { AddLink, SegmentLink, SegmentedControl } from '../../../components/links'
import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { draftKindLabels, draftKinds, draftSortKeys } from '../../../features/orders/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { draftsResource } from '../../../features/orders/api'
import { columns } from './-components/columns'
import { m } from '../../../lib/text'

const search = createListSearch({
  sortKeys: draftSortKeys,
  defaultSort: 'updatedAt',
  defaultDir: 'desc',
  filters: { kind: z.enum(draftKinds).default('draft').catch('draft') },
})

export const Route = createFileRoute('/_app/drafts')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, kind: 'draft' })] },
  head: () => ({ meta: [{ title: pageTitle(m.drafts_and_carts()) }] }),
  component: DraftsLayout,
})

function DraftsLayout() {
  const { kind } = Route.useSearch()
  const canEdit = useCan('orders.edit')
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.drafts_and_carts()}
        description={
          kind === 'draft'
            ? m.drafts_orders_that_staff_started()
            : m.drafts_customers_who_left_something()
        }
        actions={canEdit && <AddLink to="/orders/new">{m.create_order()}</AddLink>}
      />
      <SegmentedControl label={m.drafts_what_to_show()}>
        {draftKinds.map((value) => (
          <SegmentLink
            key={value}
            from={Route.fullPath}
            search={(prev) => ({ ...prev, kind: value, page: 1 })}
            activeOptions={{ exact: true }}
            resetScroll={false}
          >
            {draftKindLabels[value]}
          </SegmentLink>
        ))}
      </SegmentedControl>
      <ListToolbar
        list="drafts"
        columns={columns}
        file={{ name: m.filename_drafts(), rows: draftsResource.api.export }}
        placeholder={m.name_email_or_phone_number()}
        view={{ kind }}
      />
      <Outlet />
    </div>
  )
}
