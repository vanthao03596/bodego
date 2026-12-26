import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink, SegmentLink, SegmentedControl } from '../../../components/links'
import { ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { draftKindLabels, draftKinds, draftSortKeys } from '../../../features/orders/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'

const search = createListSearch({
  sortKeys: draftSortKeys,
  defaultSort: 'updatedAt',
  defaultDir: 'desc',
  filters: { kind: z.enum(draftKinds).default('draft').catch('draft') },
})

export const Route = createFileRoute('/_app/drafts')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, kind: 'draft' })] },
  head: () => ({ meta: [{ title: pageTitle('Drafts and carts') }] }),
  component: DraftsLayout,
})

function DraftsLayout() {
  const { kind } = Route.useSearch()
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Drafts and carts"
        description={
          kind === 'draft'
            ? 'Orders that staff started and can finish.'
            : 'Customers who left something in their cart, and how to reach them.'
        }
        actions={
          canEdit && (
            <ButtonLink to="/orders/new" variant="primary">
              <PlusIcon />
              New order
            </ButtonLink>
          )
        }
      />
      <SegmentedControl label="What to show">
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
      <ListToolbar placeholder="Name, email or phone" />
      <Outlet />
    </div>
  )
}
