import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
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
import { idParam } from '../../../lib/routing'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/products_/$productId')({
  params: idParam('productId'),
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
    meta: [{ title: pageTitle(loaderData?.title ?? m.product(), m.products()) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.product_not_found()}
      description={m.theres_no_product()}
      action={<ButtonLink to="/products">{m.products_all_products()}</ButtonLink>}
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
    <div key={product.id} className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/products">{m.products_all_products()}</BackLink>}
        title={product.title}
        badges={
          <Badge tone={productStatusTones[product.status]}>
            {productStatusLabels[product.status]}
          </Badge>
        }
        actions={
          <>
            <ButtonLink to="/translations/$productId" params={{ productId: product.id }}>
              {m.translations()}
            </ButtonLink>
            <DeleteButton
              needs="products.delete"
              name={product.title}
              description={m.products_orders_keep_what_was_bought()}
              mutation={productsResource.mutations.remove(product.id)}
              queryKey={productQuery.queryKey}
              leave={() => navigate({ to: '/products', ignoreBlocker: true })}
            />
          </>
        }
      />
      <ProductForm
        values={toProductForm(product)}
        record={product}
        submitLabel={m.save_changes()}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toProductForm(saved))
              toast.success(m.saved_name({ name: saved.title }))
            },
          })
        }
      />
    </div>
  )
}
