import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allGroupsQuery, customersResource } from '../../../features/customers/api'
import { customerName, toCustomerForm } from '../../../features/customers/model'
import { CustomerForm } from './-components/customer-form'
import { LatestOrders } from '../../../features/orders/latest-orders'
import { withSeen } from '../../../lib/crud/seen'
import { useCan } from '../../../lib/auth/auth'
import { counted, formatDate } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/customers_/$customerId')({
  params: idParam('customerId'),
  context: ({ params }) => ({ recordQuery: customersResource.queries.detail(params.customerId) }),
  loader: async ({ context }) => {
    const [record] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      loadQuery(context.queryClient, allGroupsQuery),
    ])
    return record
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: pageTitle(loaderData ? customerName(loaderData) : m.customer(), m.customers()),
      },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.customers_not_found()}
      description={m.customers_theres_no_customer()}
      action={<ButtonLink to="/customers">{m.customers_all_customers()}</ButtonLink>}
    />
  ),
  component: CustomerPage,
})

function CustomerPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: record } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(customersResource.mutations.update(record.id))
  const name = customerName(record)
  const canSeeOrders = useCan('orders.view')

  return (
    <div key={record.id} className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/customers">{m.customers_all_customers()}</BackLink>}
        title={name}
        description={m.customers_customer_since_date_count_orders_amount_paid({
          date: formatDate(record.createdAt),
          count: counted(record.orderCount),
          amount: formatMoney(record.spent),
        })}
        actions={
          <DeleteButton
            needs="customers.delete"
            name={name}
            description={m.customers_their_orders_stay()}
            mutation={customersResource.mutations.remove(record.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/customers', ignoreBlocker: true })}
          />
        }
      />
      <CustomerForm
        values={toCustomerForm(record)}
        record={record}
        submitLabel={m.save_changes()}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toCustomerForm(saved))
              toast.success(m.saved_name({ name: customerName(saved) }))
            },
          })
        }
      />
      {canSeeOrders && <LatestOrders customerId={record.id} count={10} />}
    </div>
  )
}
