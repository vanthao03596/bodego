import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Badge } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { LatestPurchaseOrders } from '../../../features/purchase-orders/latest'
import { suppliersResource } from '../../../features/suppliers/api'
import { toSupplierForm } from '../../../features/suppliers/model'
import { useCan } from '../../../lib/auth/auth'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { SupplierForm } from './-components/supplier-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/suppliers_/$supplierId')({
  params: {
    parse: ({ supplierId }) => ({ supplierId: parseIdParam(supplierId) }),
    stringify: ({ supplierId }) => ({ supplierId: String(supplierId) }),
  },
  context: ({ params }) => ({ recordQuery: suppliersResource.queries.detail(params.supplierId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.name ?? t('Nhà cung cấp // one'), t('Nhà cung cấp')) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy nhà cung cấp')}
      description={t('Không có nhà cung cấp nào với mã này. Có thể đã bị xóa.')}
      action={<ButtonLink to="/suppliers">{t('Tất cả nhà cung cấp')}</ButtonLink>}
    />
  ),
  component: SupplierPage,
})

function SupplierPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: supplier } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const canEdit = useCan('purchases.edit')
  const save = useMutation(suppliersResource.mutations.update(supplier.id))
  const { id, name, active, orderCount } = supplier

  return (
    // Another supplier is another form.
    <div key={id} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/suppliers" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả nhà cung cấp')}
          </ButtonLink>
        }
        title={name}
        badges={!active && <Badge>{t('Ngừng dùng')}</Badge>}
        actions={
          <>
            {/* The API refuses once something was ordered. */}
            {orderCount === 0 && (
              <DeleteButton
                needs="purchases.edit"
                name={name}
                description={t('Không thể hoàn tác thao tác này.')}
                mutation={suppliersResource.mutations.remove(id)}
                queryKey={recordQuery.queryKey}
                leave={() => navigate({ to: '/suppliers', ignoreBlocker: true })}
              />
            )}
            {canEdit && active && (
              <ButtonLink to="/purchase-orders/new" search={{ supplierId: id }}>
                {t('Tạo đơn nhập')}
              </ButtonLink>
            )}
          </>
        }
      />
      <SupplierForm
        values={toSupplierForm(supplier)}
        record={supplier}
        submitLabel={t('Lưu thay đổi')}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toSupplierForm(saved))
              toast.success(t('Đã lưu {name}.', { name: saved.name }))
            },
          })
        }
      />
      <LatestPurchaseOrders supplierId={id} count={10} />
    </div>
  )
}
