import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { Suspense, useState } from 'react'
import { z } from 'zod'

import { AddLink } from '../../../components/links'
import { FilterChips, ListToolbar, RecordFilter } from '../../../components/list'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../components/menu'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { allChannelsQuery } from '../../../features/channels/api'
import {
  productSortKeys,
  productStatusLabels,
  productStatuses,
} from '../../../features/products/model'
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'
import { productsResource } from '../../../features/products/api'
import { columns } from './-components/columns'
import { ProductSheetDialog } from './-components/product-sheet-dialog'
import { SpecSheetDialog } from './-components/spec-sheet-dialog'
import { m } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(m.products()) }] }),
  component: ProductsLayout,
})

function ProductsLayout() {
  const { status, channelId, categoryId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: channels } = useQuery(allChannelsQuery)
  const { data: categories } = useQuery(allCategoriesQuery)
  const canEdit = useCan('products.edit')
  const [importing, setImporting] = useState<'products' | 'specs' | null>(null)
  const close = () => setImporting(null)
  return (
    <div className="space-y-page">
      <PageHeader
        title={m.products()}
        actions={
          canEdit && (
            <>
              <Menu>
                <MenuTrigger>{m.products_import_from_excel()}</MenuTrigger>
                <MenuContent>
                  <MenuItem value="products" onSelect={() => setImporting('products')}>
                    {m.products_new_product()}
                  </MenuItem>
                  <MenuItem value="specs" onSelect={() => setImporting('specs')}>
                    {m.products_specs_of_products()}
                  </MenuItem>
                </MenuContent>
              </Menu>
              <AddLink to="/products/new">{m.add_products()}</AddLink>
            </>
          )
        }
      />
      <ListToolbar
        list="products"
        columns={columns}
        file={{ name: m.filename_products(), rows: productsResource.api.export }}
        placeholder={m.name_or_sku()}
        filters={[status, channelId, categoryId]}
      >
        <FilterChips
          label={m.status()}
          param="status"
          options={productStatuses}
          labels={productStatusLabels}
          value={status}
        />
        <RecordFilter
          label={m.sales_channel()}
          emptyLabel={m.products_all_sales_channels()}
          param="channelId"
          options={channels?.items ?? []}
          value={channelId}
        />
        <RecordFilter
          label={m.category()}
          emptyLabel={m.all_categories()}
          param="categoryId"
          options={categories?.items ?? []}
          value={categoryId}
        />
      </ListToolbar>
      <Outlet />
      {importing && (
        <Suspense>
          {importing === 'specs' ? (
            <SpecSheetDialog categoryId={categoryId} onClose={close} />
          ) : (
            <ProductSheetDialog
              // The new ones first, whatever the list was filtered by.
              onAdded={() => void navigate({ search: { sort: 'id', dir: 'desc' } })}
              onClose={close}
            />
          )}
        </Suspense>
      )}
    </div>
  )
}
