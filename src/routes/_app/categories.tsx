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

export const Route = createFileRoute('/_app/categories')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allCategoriesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Danh mục') }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: CategoriesPage,
})

function CategoriesPage() {
  const { data } = useSuspenseQuery(allCategoriesQuery)
  return (
    <SimpleList
      needs={{ edit: 'products.edit', remove: 'products.delete' }}
      title="Danh mục"
      description="Cho biết sản phẩm thuộc loại nào và có những thông số gì. Bộ sưu tập có thể chọn sản phẩm theo danh mục."
      noun="danh mục"
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: 'Tên',
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'groups',
          header: 'Mẫu thông số',
          cell: ({ id, name, groups }) => {
            const count = groups.reduce((sum, { specs }) => sum + specs.length, 0)
            const text = count > 0 ? `${formatCount(count)} thông số` : 'Chưa có'
            return (
              <AreaLink
                needs="products.view"
                to="/categories/$categoryId"
                params={{ categoryId: id }}
                aria-label={`Mẫu thông số của ${name}: ${text.toLowerCase()}`}
              >
                {text}
              </AreaLink>
            )
          },
        },
        {
          id: 'productCount',
          header: 'Sản phẩm',
          cell: ({ id, name, productCount }) => (
            <AreaLink
              needs="products.view"
              to="/products"
              search={{ categoryId: id }}
              aria-label={`${formatCount(productCount)} sản phẩm trong ${name}`}
            >
              {formatCount(productCount)}
            </AreaLink>
          ),
        },
      ]}
      remove={categoriesResource.mutations.remove}
      deleteDescription="Sản phẩm vẫn còn nhưng không có danh mục."
      form={(category, onClose) => <CategoryDialog category={category} onClose={onClose} />}
    />
  )
}
