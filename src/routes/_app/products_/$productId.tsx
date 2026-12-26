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
import { productsResource } from '../../../features/products/api'
import {
  productStatusLabels,
  productStatusTones,
  toProductForm,
} from '../../../features/products/model'
import { ProductForm } from '../../../features/products/product-form'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'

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
    ])
    return product
  },
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.title ?? 'Product', 'Products') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Product not found"
      description="There's no product with that ID. It may have been deleted."
      action={<ButtonLink to="/products">All products</ButtonLink>}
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
    <div key={product.id} className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/products" variant="ghost" size="sm" className="-ml-2.5">
            All products
          </ButtonLink>
        }
        title={product.title}
        badges={
          <Badge tone={productStatusTones[product.status]}>
            {productStatusLabels[product.status]}
          </Badge>
        }
        actions={
          <DeleteButton
            name={product.title}
            description="Orders keep their own copy of what was bought. This can't be undone; to hide a product, archive it instead."
            mutation={productsResource.mutations.remove(product.id)}
            queryKey={productQuery.queryKey}
            leave={() => navigate({ to: '/products', ignoreBlocker: true })}
          />
        }
      />
      <ProductForm
        values={toProductForm(product)}
        product={product}
        submitLabel={save.isPending ? 'Saving' : 'Save changes'}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset) =>
          save.mutate(changes, {
            onSuccess: (saved) => {
              reset(toProductForm(saved))
              toast.success(`Saved ${saved.title}.`)
            },
          })
        }
      />
    </div>
  )
}
