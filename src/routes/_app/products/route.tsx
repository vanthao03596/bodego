import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { Suspense, useState } from 'react'
import { z } from 'zod'

import { PlusIcon } from '../../../components/icons'
import { ButtonLink } from '../../../components/links'
import { RecordField } from '../../../components/form-fields'
import { FilterChips, ListToolbar } from '../../../components/list'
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
import { t } from '../../../lib/text'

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
  head: () => ({ meta: [{ title: pageTitle(t('Sản phẩm')) }] }),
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
        title={t('Sản phẩm')}
        actions={
          canEdit && (
            <>
              <Menu>
                <MenuTrigger>{t('Nhập từ Excel')}</MenuTrigger>
                <MenuContent>
                  <MenuItem value="products" onSelect={() => setImporting('products')}>
                    {t('Sản phẩm mới')}
                  </MenuItem>
                  <MenuItem value="specs" onSelect={() => setImporting('specs')}>
                    {t('Thông số của sản phẩm')}
                  </MenuItem>
                </MenuContent>
              </Menu>
              <ButtonLink to="/products/new" variant="primary">
                <PlusIcon />
                {t('Thêm sản phẩm')}
              </ButtonLink>
            </>
          )
        }
      />
      <ListToolbar
        list="products"
        columns={columns}
        file={{ name: t('san-pham'), rows: productsResource.api.export }}
        placeholder={t('Tên hoặc SKU')}
        filters={[status, channelId, categoryId]}
      >
        <FilterChips
          label={t('Trạng thái')}
          param="status"
          options={productStatuses}
          labels={productStatusLabels}
          value={status}
        />
        <RecordField
          label={t('Kênh bán hàng // one')}
          emptyLabel={t('Tất cả kênh bán hàng')}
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
          label={t('Danh mục // one')}
          emptyLabel={t('Tất cả danh mục')}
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
