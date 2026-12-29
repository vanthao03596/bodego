import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { AreaLink } from '../../components/links'
import { SimpleList } from '../../components/simple-list'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allCategoriesQuery, categoriesResource } from '../../features/categories/api'
import { CategoryDialog } from '../../features/categories/category-dialog'
import { formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { t } from '../../lib/text'

export const Route = createFileRoute('/_app/categories')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allCategoriesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Danh mục')) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: CategoriesPage,
})

function CategoriesPage() {
  const { data } = useSuspenseQuery(allCategoriesQuery)
  return (
    <SimpleList
      needs={{ edit: 'products.edit', remove: 'products.delete' }}
      title={t('Danh mục')}
      description={t(
        'Cho biết sản phẩm thuộc loại nào và có những thông số gì. Bộ sưu tập có thể chọn sản phẩm theo danh mục.',
      )}
      noun={t('danh mục // noun')}
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: t('Tên'),
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'groups',
          header: t('Mẫu thông số'),
          cell: ({ id, name, groups }) => {
            const count = groups.reduce((sum, { specs }) => sum + specs.length, 0)
            const text =
              count > 0 ? t('{count} thông số', { count: formatCount(count) }) : t('Chưa có')
            return (
              <AreaLink
                needs="products.view"
                to="/categories/$categoryId"
                params={{ categoryId: id }}
                aria-label={t('Mẫu thông số của {name}: {count}', {
                  name,
                  count: text.toLowerCase(),
                })}
              >
                {text}
              </AreaLink>
            )
          },
        },
        {
          id: 'productCount',
          header: t('Sản phẩm'),
          cell: ({ id, name, productCount }) => (
            <AreaLink
              needs="products.view"
              to="/products"
              search={{ categoryId: id }}
              aria-label={t('{count} sản phẩm trong {name}', {
                count: formatCount(productCount),
                name,
              })}
            >
              {formatCount(productCount)}
            </AreaLink>
          ),
        },
      ]}
      remove={categoriesResource.mutations.remove}
      deleteDescription={t('Sản phẩm vẫn còn nhưng không có danh mục.')}
      form={(category, onClose) => <CategoryDialog category={category} onClose={onClose} />}
    />
  )
}
