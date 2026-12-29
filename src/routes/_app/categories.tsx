import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { AreaLink } from '../../components/links'
import { SimpleList, nameColumn } from '../../components/simple-list'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allCategoriesQuery, categoriesResource } from '../../features/categories/api'
import { CategoryDialog } from '../../features/categories/category-dialog'
import { counted, formatCount } from '../../lib/format'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/categories')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allCategoriesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.categories()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: CategoriesPage,
})

function CategoriesPage() {
  const { data } = useSuspenseQuery(allCategoriesQuery)
  return (
    <SimpleList
      needs={{ edit: 'products.edit', remove: 'products.delete' }}
      title={m.categories()}
      description={m.categories_what_kind_of_product()}
      noun={m.noun_category}
      rows={data.items}
      columns={[
        nameColumn,
        {
          id: 'groups',
          header: m.spec_template(),
          cell: ({ id, name, groups }) => {
            const count = groups.reduce((sum, { specs }) => sum + specs.length, 0)
            const text =
              count > 0 ? m.categories_specs({ count: counted(count) }) : m.categories_none_yet()
            return (
              <AreaLink
                needs="products.view"
                to="/categories/$categoryId"
                params={{ categoryId: id }}
                aria-label={m.categories_spec_template_of({ name, count: text.toLowerCase() })}
              >
                {text}
              </AreaLink>
            )
          },
        },
        {
          id: 'productCount',
          header: m.products(),
          cell: ({ id, name, productCount }) => (
            <AreaLink
              needs="products.view"
              to="/products"
              search={{ categoryId: id }}
              aria-label={m.categories_products_in({ count: counted(productCount), name })}
            >
              {formatCount(productCount)}
            </AreaLink>
          ),
        },
      ]}
      remove={categoriesResource.mutations.remove}
      deleteDescription={m.categories_products_stay_without_category()}
      form={(category, onClose) => <CategoryDialog category={category} onClose={onClose} />}
    />
  )
}
