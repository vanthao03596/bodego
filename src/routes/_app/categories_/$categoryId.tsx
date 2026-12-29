import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery, categoriesResource } from '../../../features/categories/api'
import { allSpecsQuery } from '../../../features/specs/api'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { TemplateForm } from './-components/template-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/categories_/$categoryId')({
  params: idParam('categoryId'),
  context: ({ params }) => ({ recordQuery: categoriesResource.queries.detail(params.categoryId) }),
  loader: async ({ context }) => {
    const [category] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      loadQuery(context.queryClient, allCategoriesQuery),
      loadQuery(context.queryClient, allSpecsQuery),
    ])
    return category
  },
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.name ?? m.category(), m.categories()) }],
  }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.categories_category_not_found()}
      description={m.categories_theres_no_category()}
      action={<ButtonLink to="/categories">{m.all_categories()}</ButtonLink>}
    />
  ),
  component: CategoryPage,
})

function CategoryPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: category } = useSuspenseQuery(recordQuery)
  const save = useMutation(categoriesResource.mutations.update(category.id))

  return (
    <div key={category.id} className="max-w-short space-y-page">
      <RecordHeader
        back={<BackLink to="/categories">{m.all_categories()}</BackLink>}
        title={m.categories_spec_template({ name: category.name })}
        description={m.categories_when_you_add_product()}
      />
      <TemplateForm
        category={category}
        saving={save.isPending}
        error={save.error}
        onSubmit={(groups, reset, opened) =>
          save.mutate(withSeen({ groups }, opened), {
            onSuccess: (saved) => {
              reset(saved)
              toast.success(m.categories_saved_spec_template_of({ name: saved.name }))
            },
          })
        }
      />
    </div>
  )
}
