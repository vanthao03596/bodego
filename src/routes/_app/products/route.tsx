import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { Suspense, useState } from 'react'
import { z } from 'zod'

import { Button } from '../../../components/button'
import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { RecordField } from '../../../components/form-fields'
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
import { useCan } from '../../../lib/auth/auth'
import { createListSearch } from '../../../lib/crud/list-search'
import { deferQuery } from '../../../lib/route-loading'
import { productsResource } from '../../../features/products/api'
import { columns } from './-components/columns'
import { SpecSheetDialog } from './-components/spec-sheet-dialog'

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
  head: () => ({ meta: [{ title: pageTitle('Sản phẩm') }] }),
  component: ProductsLayout,
})

function ProductsLayout() {
  const { status, channelId, categoryId } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: channels } = useQuery(allChannelsQuery)
  const { data: categories } = useQuery(allCategoriesQuery)
  const canEdit = useCan('products.edit')
  const [filling, setFilling] = useState(false)
  return (
    <div className="space-y-page">
      <PageHeader
        title="Sản phẩm"
        actions={
          canEdit && (
            <>
              <Button onClick={() => setFilling(true)}>Nhập thông số</Button>
              <ButtonLink to="/products/new" variant="primary">
                <PlusIcon />
                Thêm sản phẩm
              </ButtonLink>
            </>
          )
        }
      />
      <ListToolbar
        list="products"
        columns={columns}
        file={{ name: 'san-pham', rows: productsResource.api.export }}
        placeholder="Tên hoặc SKU"
        filters={[status, channelId, categoryId]}
      >
        <FilterChips
          label="Trạng thái"
          param="status"
          options={productStatuses}
          labels={productStatusLabels}
          value={status}
        />
        <RecordField
          label="Kênh bán hàng"
          emptyLabel="Tất cả kênh bán hàng"
          options={channels?.items ?? []}
          value={channelId}
          onValueChange={(id) =>
            navigate({
              search: (prev) => ({ ...prev, channelId: id ?? undefined, page: 1 }),
              resetScroll: false,
            })
          }
        />
        <RecordField
          label="Danh mục"
          emptyLabel="Tất cả danh mục"
          options={categories?.items ?? []}
          value={categoryId}
          onValueChange={(id) =>
            navigate({
              search: (prev) => ({ ...prev, categoryId: id ?? undefined, page: 1 }),
              resetScroll: false,
            })
          }
        />
      </ListToolbar>
      <Outlet />
      {filling && (
        <Suspense>
          <SpecSheetDialog categoryId={categoryId} onClose={() => setFilling(false)} />
        </Suspense>
      )}
    </div>
  )
}
