import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allGroupsQuery, customersResource } from '../../../features/customers/api'
import { customerName, toCustomerForm } from '../../../features/customers/model'
import { CustomerForm } from './-components/customer-form'
import { LatestOrders } from '../../../features/orders/latest-orders'
import { withSeen } from '../../../lib/crud/seen'
import { useCan } from '../../../lib/auth/auth'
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
    meta: [
      { title: pageTitle(loaderData ? customerName(loaderData) : 'Khách hàng', 'Khách hàng') },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Không tìm thấy khách hàng"
      description="Không có khách hàng nào với mã này. Có thể đã bị xóa."
      action={<ButtonLink to="/customers">Tất cả khách hàng</ButtonLink>}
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
    // Another customer is another form.
    <div key={record.id} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/customers" variant="ghost" size="sm" className="flush-l">
            Tất cả khách hàng
          </ButtonLink>
        }
        title={name}
        description={`Khách hàng từ ${formatDate(record.createdAt)}. ${formatCount(record.orderCount)} đơn hàng, đã trả ${formatMoney(record.spent)}.`}
        actions={
          <>
            <DeleteButton
              needs="customers.delete"
              name={name}
              description="Đơn hàng của khách vẫn còn nhưng không gắn với khách nữa. Không thể hoàn tác thao tác này."
              mutation={customersResource.mutations.remove(record.id)}
              queryKey={recordQuery.queryKey}
              leave={() => navigate({ to: '/customers', ignoreBlocker: true })}
            />
          </>
        }
      />
      <CustomerForm
        values={toCustomerForm(record)}
        record={record}
        submitLabel="Lưu thay đổi"
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toCustomerForm(saved))
              toast.success(`Đã lưu ${customerName(saved)}.`)
            },
          })
        }
      />
      {canSeeOrders && <LatestOrders customerId={record.id} count={10} />}
    </div>
  )
}
