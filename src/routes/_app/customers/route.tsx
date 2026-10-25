import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { customerPageSizes } from '../../../api/customers'
import { customerSortKeys, customerStatuses, customerTiers, sortDirections } from '../../../api/types'
import { ButtonLink, SegmentLink, SegmentedControl } from '../../../components/links'
import { SearchInput } from '../../../components/search-input'
import { PageHeader, SelectField } from '../../../components/ui'
import { customerStatusLabels, customerTierLabels } from '../../../lib/labels'
import { isOneOf } from '../../../lib/utils'

/*
 * The customer list keeps all of its state in the URL, so any view can be
 * bookmarked, shared, or restored with the back button.
 *
 * This layout owns the search schema and the toolbar; the results are the
 * child index route. When a filter changes, only the child's loader re-runs and
 * only its pending boundary can appear, so the search box never unmounts (or
 * loses focus) mid-typing. Customer detail pages live in `customers_/`, which
 * keeps the `/customers/...` URL without rendering inside this layout.
 */

const searchDefaults = {
  q: '',
  sort: 'name',
  dir: 'asc',
  page: 1,
  pageSize: 25,
  view: 'table',
} as const

const customersSearchSchema = z.object({
  q: z.string().trim().max(100).default(searchDefaults.q).catch(searchDefaults.q),
  status: z.enum(customerStatuses).optional().catch(undefined),
  tier: z.enum(customerTiers).optional().catch(undefined),
  sort: z.enum(customerSortKeys).default(searchDefaults.sort).catch(searchDefaults.sort),
  dir: z.enum(sortDirections).default(searchDefaults.dir).catch(searchDefaults.dir),
  page: z.number().int().min(1).default(searchDefaults.page).catch(searchDefaults.page),
  pageSize: z
    .literal(customerPageSizes)
    .default(searchDefaults.pageSize)
    .catch(searchDefaults.pageSize),
  view: z.enum(['table', 'cards']).default(searchDefaults.view).catch(searchDefaults.view),
})

export const Route = createFileRoute('/_app/customers')({
  validateSearch: customersSearchSchema,
  search: { middlewares: [stripSearchParams(searchDefaults)] },
  head: () => ({ meta: [{ title: 'Customers · Acme Admin' }] }),
  component: CustomersLayout,
})

function CustomersLayout() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        description="Every filter, sort and page is part of the URL, so this exact view can be shared."
      />
      <Toolbar />
      <Outlet />
    </div>
  )
}

function Toolbar() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const filtered = search.q !== '' || search.status !== undefined || search.tier !== undefined

  return (
    <div className="flex flex-wrap items-end gap-3">
      <SearchInput
        label="Search"
        placeholder="Name or email"
        value={search.q}
        className="w-full sm:w-64"
        // Typing replaces the history entry instead of adding one per keystroke.
        onSearch={(q) =>
          navigate({ search: (prev) => ({ ...prev, q, page: 1 }), replace: true, resetScroll: false })
        }
      />
      <SelectField
        label="Status"
        value={search.status ?? ''}
        onChange={(event) => {
          const value = event.target.value
          navigate({
            search: (prev) => ({
              ...prev,
              status: isOneOf(customerStatuses, value) ? value : undefined,
              page: 1,
            }),
            resetScroll: false,
          })
        }}
      >
        <option value="">All statuses</option>
        {customerStatuses.map((status) => (
          <option key={status} value={status}>
            {customerStatusLabels[status]}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Tier"
        value={search.tier ?? ''}
        onChange={(event) => {
          const value = event.target.value
          navigate({
            search: (prev) => ({
              ...prev,
              tier: isOneOf(customerTiers, value) ? value : undefined,
              page: 1,
            }),
            resetScroll: false,
          })
        }}
      >
        <option value="">All tiers</option>
        {customerTiers.map((tier) => (
          <option key={tier} value={tier}>
            {customerTierLabels[tier]}
          </option>
        ))}
      </SelectField>
      {filtered && (
        <ButtonLink
          from={Route.fullPath}
          // Clears the filters but keeps how the list is presented.
          search={({ sort, dir, pageSize, view }) => ({ sort, dir, pageSize, view })}
          variant="ghost"
          resetScroll={false}
        >
          Clear filters
        </ButtonLink>
      )}
      <SegmentedControl label="Layout" className="ml-auto">
        <SegmentLink
          from={Route.fullPath}
          search={(prev) => ({ ...prev, view: 'table' })}
          activeOptions={{ exact: true }}
          resetScroll={false}
        >
          Table
        </SegmentLink>
        <SegmentLink
          from={Route.fullPath}
          search={(prev) => ({ ...prev, view: 'cards' })}
          activeOptions={{ exact: true }}
          resetScroll={false}
        >
          Cards
        </SegmentLink>
      </SegmentedControl>
    </div>
  )
}
