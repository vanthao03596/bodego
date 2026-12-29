import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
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
import { idParam } from '../../../lib/routing'
import { SupplierForm } from './-components/supplier-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/suppliers_/$supplierId')({
  params: idParam('supplierId'),
  context: ({ params }) => ({ recordQuery: suppliersResource.queries.detail(params.supplierId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.name ?? m.supplier(), m.suppliers()) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.suppliers_not_found()}
      description={m.suppliers_theres_no_supplier()}
      action={<ButtonLink to="/suppliers">{m.suppliers_all_suppliers()}</ButtonLink>}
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
    <div key={id} className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/suppliers">{m.suppliers_all_suppliers()}</BackLink>}
        title={name}
        badges={!active && <Badge>{m.suppliers_no_longer_used()}</Badge>}
        actions={
          <>
            {/* The API refuses once something was ordered. */}
            {orderCount === 0 && (
              <DeleteButton
                needs="purchases.edit"
                name={name}
                description={m.this_cant_be_undone()}
                mutation={suppliersResource.mutations.remove(id)}
                queryKey={recordQuery.queryKey}
                leave={() => navigate({ to: '/suppliers', ignoreBlocker: true })}
              />
            )}
            {canEdit && active && (
              <ButtonLink to="/purchase-orders/new" search={{ supplierId: id }}>
                {m.create_purchase_order()}
              </ButtonLink>
            )}
          </>
        }
      />
      <SupplierForm
        values={toSupplierForm(supplier)}
        record={supplier}
        submitLabel={m.save_changes()}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toSupplierForm(saved))
              toast.success(m.saved_name({ name: saved.name }))
            },
          })
        }
      />
      <LatestPurchaseOrders supplierId={id} count={10} />
    </div>
  )
}
