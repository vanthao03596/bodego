import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery, categoriesResource } from '../../../features/categories/api'
import { allSpecsQuery } from '../../../features/specs/api'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { TemplateForm } from './-components/template-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/categories_/$categoryId')({
  params: {
    parse: ({ categoryId }) => ({ categoryId: parseIdParam(categoryId) }),
    stringify: ({ categoryId }) => ({ categoryId: String(categoryId) }),
  },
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
    meta: [{ title: pageTitle(loaderData?.name ?? t('Danh mục // one'), t('Danh mục')) }],
  }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy danh mục')}
      description={t('Không có danh mục nào với mã này. Có thể nó đã bị xóa.')}
      action={<ButtonLink to="/categories">{t('Tất cả danh mục')}</ButtonLink>}
    />
  ),
  component: CategoryPage,
})

function CategoryPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: category } = useSuspenseQuery(recordQuery)
  const save = useMutation(categoriesResource.mutations.update(category.id))

  return (
    // Another category is another form.
    <div key={category.id} className="max-w-short space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/categories" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả danh mục')}
          </ButtonLink>
        }
        title={t('Mẫu thông số: {name}', { name: category.name })}
        description={t(
          'Khi thêm sản phẩm vào danh mục này, form hiện sẵn các ô dưới đây. Khách thấy đúng thứ tự này trên trang bán hàng.',
        )}
      />
      <TemplateForm
        category={category}
        saving={save.isPending}
        error={save.error}
        onSubmit={(groups, reset, opened) =>
          save.mutate(withSeen({ groups }, opened), {
            onSuccess: (saved) => {
              reset(saved)
              toast.success(t('Đã lưu mẫu thông số của {name}.', { name: saved.name }))
            },
          })
        }
      />
    </div>
  )
}
