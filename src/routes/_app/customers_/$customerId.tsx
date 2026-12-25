import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allGroupsQuery, customersResource } from '../../../features/customers/api'
import { customerName, toCustomerForm } from '../../../features/customers/model'
import { CustomerForm } from '../../../features/customers/customer-form'
import { CustomerOrders } from '../../../features/orders/customer-orders'
import { formatCount, formatDate } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'

export const Route = createFileRoute('/_app/customers_/$customerId')({
  params: {
    parse: ({ customerId }) => ({ customerId: parseIdParam(customerId) }),
    stringify: ({ customerId }) => ({ customerId: String(customerId) }),
  },
  context: ({ params }) => ({ recordQuery: customersResource.queries.detail(params.customerId) }),
  loader: async ({ context }) => {
    const [record] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      loadQuery(context.queryClient, allGroupsQuery),
    ])
    return record
  },
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData ? customerName(loaderData) : 'Customer', 'Customers') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Customer not found"
      description="There's no customer with that ID. It may have been deleted."
      action={<ButtonLink to="/customers">All customers</ButtonLink>}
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

  return (
    // Another customer is another form.
    <div key={record.id} className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/customers" variant="ghost" size="sm" className="-ml-2.5">
            All customers
          </ButtonLink>
        }
        title={name}
        description={`Customer since ${formatDate(record.createdAt)}. ${formatCount(record.orderCount)} ${record.orderCount === 1 ? 'order' : 'orders'}, ${formatMoney(record.spent)} paid.`}
        actions={
          <>
            <DeleteButton
              name={name}
              description="Their orders stay, without a link to them. This can't be undone."
              mutation={customersResource.mutations.remove(record.id)}
              queryKey={recordQuery.queryKey}
              leave={() => navigate({ to: '/customers', ignoreBlocker: true })}
            />
          </>
        }
      />
      <CustomerForm
        values={toCustomerForm(record)}
        submitLabel={save.isPending ? 'Saving' : 'Save changes'}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset) =>
          save.mutate(changes, {
            onSuccess: (saved) => {
              reset(toCustomerForm(saved))
              toast.success(`Saved ${customerName(saved)}.`)
            },
          })
        }
      />
      <CustomerOrders customerId={record.id} />
    </div>
  )
}
