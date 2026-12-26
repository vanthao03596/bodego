import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { SelectField } from '../../../components/form-fields'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { allChannelsQuery } from '../../../features/channels/api'
import {
  productSortKeys,
  productStatusLabels,
  productStatuses,
} from '../../../features/products/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'

/*
 * This layout owns the search schema and the toolbar; the results are the child
 * index route. Changing a filter only reloads the child, so the search box never
 * loses focus. Every list in the app is built like this one.
 */

const search = createListSearch({
  sortKeys: productSortKeys,
  defaultSort: 'title',
  filters: {
    status: z.array(z.enum(productStatuses)).default([]).catch([]),
    channelId: z.number().int().positive().optional().catch(undefined),
    categoryId: z.number().int().positive().optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/products')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, status: [] })] },
  loader: ({ context }) => {
    deferQuery(context.queryClient, allChannelsQuery)
    deferQuery(context.queryClient, allCategoriesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Products') }] }),
  component: ProductsLayout,
})

function ProductsLayout() {
  const { status, channelId, categoryId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: channels } = useQuery(allChannelsQuery)
  const { data: categories } = useQuery(allCategoriesQuery)
  const canEdit = useCanEdit()
  return (
    <div className="space-y-5">
      <PageHeader
        title="Products"
        actions={
          canEdit && (
            <ButtonLink to="/products/new" variant="primary">
              <PlusIcon />
              New product
            </ButtonLink>
          )
        }
      />
      <ListToolbar
        placeholder="Title or SKU"
        filtered={status.length > 0 || channelId !== undefined || categoryId !== undefined}
      >
        <FilterChips
          label="Status"
          param="status"
          options={productStatuses}
          labels={productStatusLabels}
          value={status}
        />
        <SelectField
          label="Sales channel"
          value={channelId ?? ''}
          onChange={(event) =>
            navigate({
              search: (prev) => ({
                ...prev,
                channelId: Number(event.target.value) || undefined,
                page: 1,
              }),
              resetScroll: false,
            })
          }
        >
          <option value="">Any</option>
          {channels?.items.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Category"
          value={categoryId ?? ''}
          onChange={(event) =>
            navigate({
              search: (prev) => ({
                ...prev,
                categoryId: Number(event.target.value) || undefined,
                page: 1,
              }),
              resetScroll: false,
            })
          }
        >
          <option value="">Any</option>
          {categories?.items.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
      </ListToolbar>
      <Outlet />
    </div>
  )
}
