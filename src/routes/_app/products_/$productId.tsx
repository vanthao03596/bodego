import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Badge } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { allChannelsQuery } from '../../../features/channels/api'
import { allColorsQuery } from '../../../features/colors/api'
import { productsResource } from '../../../features/products/api'
import {
  productStatusLabels,
  productStatusTones,
  toProductForm,
} from '../../../features/products/model'
import { allSpecsQuery } from '../../../features/specs/api'
import { ProductForm } from './-components/product-form'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/products_/$productId')({
  params: {
    parse: ({ productId }) => ({ productId: parseIdParam(productId) }),
    stringify: ({ productId }) => ({ productId: String(productId) }),
  },
  context: ({ params }) => ({ productQuery: productsResource.queries.detail(params.productId) }),
  loader: async ({ context }) => {
    const [product] = await Promise.all([
      loadQuery(context.queryClient, context.productQuery),
      loadQuery(context.queryClient, allChannelsQuery),
      loadQuery(context.queryClient, allCategoriesQuery),
      loadQuery(context.queryClient, allColorsQuery),
      loadQuery(context.queryClient, allSpecsQuery),
    ])
    return product
  },
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.title ?? t('Sản phẩm // one'), t('Sản phẩm')) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy sản phẩm')}
      description={t('Không có sản phẩm nào với mã này. Có thể nó đã bị xóa.')}
      action={<ButtonLink to="/products">{t('Tất cả sản phẩm')}</ButtonLink>}
    />
  ),
  component: ProductPage,
})

function ProductPage() {
  const { productQuery } = Route.useRouteContext()
  const { data: product } = useSuspenseQuery(productQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(productsResource.mutations.update(product.id))

  return (
    // Another product is another form.
    <div key={product.id} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/products" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả sản phẩm')}
          </ButtonLink>
        }
        title={product.title}
        badges={
          <Badge tone={productStatusTones[product.status]}>
            {productStatusLabels[product.status]}
          </Badge>
        }
        actions={
          <>
            <ButtonLink to="/translations/$productId" params={{ productId: product.id }}>
              {t('Bản dịch')}
            </ButtonLink>
            <DeleteButton
              needs="products.delete"
              name={product.title}
              description={t(
                'Đơn hàng vẫn giữ thông tin đã mua. Không thể hoàn tác thao tác này; nếu chỉ muốn ẩn, hãy lưu trữ sản phẩm.',
              )}
              mutation={productsResource.mutations.remove(product.id)}
              queryKey={productQuery.queryKey}
              leave={() => navigate({ to: '/products', ignoreBlocker: true })}
            />
          </>
        }
      />
      <ProductForm
        values={toProductForm(product)}
        product={product}
        submitLabel={t('Lưu thay đổi')}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toProductForm(saved))
              toast.success(t('Đã lưu {name}.', { name: saved.title }))
            },
          })
        }
      />
    </div>
  )
}
