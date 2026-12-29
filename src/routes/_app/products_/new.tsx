import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allCategoriesQuery } from '../../../features/categories/api'
import { allChannelsQuery } from '../../../features/channels/api'
import { allColorsQuery } from '../../../features/colors/api'
import { productsResource } from '../../../features/products/api'
import { blankVariant } from '../../../features/products/model'
import type { ProductForm as Values } from '../../../features/products/model'
import { allSpecsQuery } from '../../../features/specs/api'
import { ProductForm } from './-components/product-form'
import { loadQuery } from '../../../lib/route-loading'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/products_/new')({
  loader: async ({ context }) => {
    await Promise.all([
      loadQuery(context.queryClient, allChannelsQuery),
      loadQuery(context.queryClient, allCategoriesQuery),
      loadQuery(context.queryClient, allColorsQuery),
      loadQuery(context.queryClient, allSpecsQuery),
    ])
  },
  head: () => ({ meta: [{ title: pageTitle(t('Thêm sản phẩm // a new one'), t('Sản phẩm')) }] }),
  pendingComponent: RecordPending,
  component: NewProductPage,
})

const blankProduct: Values = {
  title: '',
  handle: '',
  status: 'draft',
  description: '',
  images: [],
  specs: [],
  attributes: [],
  categoryId: null,
  channels: [],
  options: [],
  variants: [blankVariant],
}

function NewProductPage() {
  const navigate = Route.useNavigate()
  const create = useMutation(productsResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/products" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả sản phẩm')}
          </ButtonLink>
        }
        title={t('Thêm sản phẩm // a new one')}
      />
      <ProductForm
        values={blankProduct}
        submitLabel={t('Tạo sản phẩm')}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (product) => {
              toast.success(t('Đã tạo {name}.', { name: product.title }))
              await navigate({
                to: '/products/$productId',
                params: { productId: product.id },
                replace: true,
                ignoreBlocker: true,
              })
            },
          })
        }
      />
    </div>
  )
}
