import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { BackLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { Badge } from '../../../components/ui'
import { allGroupsQuery } from '../../../features/customers/api'
import { discountsResource, endDiscount } from '../../../features/discounts/api'
import {
  describeDiscount,
  discountStatusLabels,
  discountStatusTones,
  toDiscountForm,
} from '../../../features/discounts/model'
import { DiscountForm } from './-components/discount-form'
import type { Discount } from '../../../features/discounts/model'
import { withSeen } from '../../../lib/crud/seen'
import { useCan } from '../../../lib/auth/auth'
import { counted } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { errorMessage } from '../../../lib/utils'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/discounts_/$discountId')({
  params: idParam('discountId'),
  context: ({ params }) => ({ recordQuery: discountsResource.queries.detail(params.discountId) }),
  loader: async ({ context }) => {
    const [record] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      loadQuery(context.queryClient, allGroupsQuery),
    ])
    return record
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: pageTitle(loaderData ? loaderData.title : m.discounts_discount(), m.discounts()) },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.discounts_not_found()}
      description={m.discounts_theres_no_discount()}
      action={<ButtonLink to="/discounts">{m.discounts_all_discounts()}</ButtonLink>}
    />
  ),
  component: DiscountPage,
})

function DiscountPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: record } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(discountsResource.mutations.update(record.id))
  const name = record.title

  return (
    <div key={record.id} className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/discounts">{m.discounts_all_discounts()}</BackLink>}
        title={name}
        badges={
          <Badge tone={discountStatusTones[record.status]}>
            {discountStatusLabels[record.status]}
          </Badge>
        }
        description={m.discounts_used_in_orders({
          discount: describeDiscount(record),
          count: counted(record.usedCount),
        })}
        actions={
          <>
            <EndButton discount={record} />
            <DeleteButton
              needs="discounts.edit"
              name={name}
              description={m.discounts_used_in_orders_cant()}
              mutation={discountsResource.mutations.remove(record.id)}
              queryKey={recordQuery.queryKey}
              leave={() => navigate({ to: '/discounts', ignoreBlocker: true })}
            />
          </>
        }
      />
      <DiscountForm
        values={toDiscountForm(record)}
        record={record}
        submitLabel={m.save_changes()}
        saving={save.isPending}
        error={save.error}
        // Always every field: what one means depends on the others.
        onSubmit={(values, _changes, reset, opened) =>
          save.mutate(withSeen(values, opened), {
            onSuccess: (saved) => {
              reset(toDiscountForm(saved))
              toast.success(m.saved_name({ name: saved.title }))
            },
          })
        }
      />
    </div>
  )
}

/** Stops the discount now. Orders that already have it keep it. */
function EndButton({ discount }: { discount: Discount }) {
  const end = useMutation(endDiscount(discount.id))
  const canEdit = useCan('discounts.edit')
  // Stays mounted once it has ended, to still say that it did.
  if (!canEdit || discount.status === 'expired') return null
  return (
    <Button
      disabled={end.isPending}
      onClick={() =>
        end.mutate(undefined, {
          onSuccess: () => toast.success(m.discounts_ended_name({ name: discount.title })),
          onError: (error) => toast.error(errorMessage(error)),
        })
      }
    >
      {m.discounts_end_now()}
    </Button>
  )
}
