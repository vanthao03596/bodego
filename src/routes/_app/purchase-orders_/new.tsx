import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery } from '../../../features/inventory/api'
import { purchaseOrdersResource } from '../../../features/purchase-orders/api'
import { blankPurchase, repeatPurchase } from '../../../features/purchase-orders/model'
import { activeSuppliersQuery } from '../../../features/suppliers/api'
import { taxSettingsQuery } from '../../../features/taxes/api'
import { loadQuery } from '../../../lib/route-loading'
import { useOnceKey } from '../../../lib/use-once-key'
import { PurchaseOrderForm } from './-components/purchase-order-form'
import { t } from '../../../lib/text'

const id = z.number().int().positive().optional().catch(undefined)

export const Route = createFileRoute('/_app/purchase-orders_/new')({
  /** Starts with a supplier, or as a copy of another order. */
  validateSearch: z.object({ supplierId: id, from: id }),
  loaderDeps: ({ search: { from } }) => ({ from }),
  loader: async ({ context: { queryClient }, deps: { from } }) => {
    const [copied] = await Promise.all([
      from ? loadQuery(queryClient, purchaseOrdersResource.queries.detail(from)) : undefined,
      loadQuery(queryClient, allLocationsQuery),
      loadQuery(queryClient, activeSuppliersQuery),
      loadQuery(queryClient, taxSettingsQuery),
    ])
    return copied
  },
  head: () => ({ meta: [{ title: pageTitle(t('Tạo đơn nhập'), t('Đơn nhập hàng')) }] }),
  pendingComponent: RecordPending,
  component: NewPurchaseOrderPage,
})

function NewPurchaseOrderPage() {
  const navigate = Route.useNavigate()
  const key = useOnceKey()
  const copied = Route.useLoaderData()
  const { supplierId } = Route.useSearch()
  const { data: suppliers } = useSuspenseQuery(activeSuppliersQuery)
  const { data: locations } = useSuspenseQuery(allLocationsQuery)
  const { data: taxes } = useSuspenseQuery(taxSettingsQuery)
  const create = useMutation(purchaseOrdersResource.mutations.create())
  const supplier = suppliers.items.find((one) => one.id === supplierId)

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/purchase-orders" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả đơn nhập')}
          </ButtonLink>
        }
        title={t('Tạo đơn nhập')}
        description={copied && t('Chép từ {name}.', { name: copied.name })}
      />
      <PurchaseOrderForm
        // Another start is another form.
        key={copied?.id}
        values={
          copied
            ? repeatPurchase(copied, suppliers.items)
            : {
                ...blankPurchase,
                taxIncluded: taxes.purchaseIncluded,
                taxInCost: taxes.purchaseInCost,
                supplierId: supplier ? String(supplier.id) : '',
                paymentTerms: supplier?.paymentTerms ?? '',
                toLocationId: locations.items.length === 1 ? String(locations.items[0].id) : '',
              }
        }
        ready={copied !== undefined}
        // Stays locked after a successful save, until the navigation away unmounts the form.
        saving={create.isPending || create.isSuccess}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(
            { key, ...values },
            {
              onSuccess: async (saved) => {
                toast.success(
                  values.place
                    ? t('Đã đặt {name}.', { name: saved.name })
                    : t('Đã lưu nháp {name}.', { name: saved.name }),
                )
                await navigate({
                  to: '/purchase-orders/$orderId',
                  params: { orderId: saved.id },
                  replace: true,
                  ignoreBlocker: true,
                })
              },
            },
          )
        }
      />
    </div>
  )
}
