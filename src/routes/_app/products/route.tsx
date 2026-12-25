import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { FilterChips, ListToolbar } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import {
  productSortKeys,
  productStatusLabels,
  productStatuses,
} from '../../../features/products/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'

/*
 * This layout owns the search schema and the toolbar; the results are the child
 * index route. Changing a filter only reloads the child, so the search box never
 * loses focus. Every list in the app is built like this one.
 */

const search = createListSearch({
  sortKeys: productSortKeys,
  defaultSort: 'title',
  filters: { status: z.array(z.enum(productStatuses)).default([]).catch([]) },
})

export const Route = createFileRoute('/_app/products')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, status: [] })] },
  head: () => ({ meta: [{ title: pageTitle('Products') }] }),
  component: ProductsLayout,
})

function ProductsLayout() {
  const { status } = Route.useSearch()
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
      <ListToolbar placeholder="Title or SKU" filtered={status.length > 0}>
        <FilterChips
          label="Status"
          param="status"
          options={productStatuses}
          labels={productStatusLabels}
          value={status}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
