import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { ButtonLink } from '../../../components/links'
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
import { DiscountForm } from '../../../features/discounts/discount-form'
import type { Discount } from '../../../features/discounts/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { formatCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { errorMessage } from '../../../lib/utils'

export const Route = createFileRoute('/_app/discounts_/$discountId')({
  params: {
    parse: ({ discountId }) => ({ discountId: parseIdParam(discountId) }),
    stringify: ({ discountId }) => ({ discountId: String(discountId) }),
  },
  context: ({ params }) => ({ recordQuery: discountsResource.queries.detail(params.discountId) }),
  loader: async ({ context }) => {
    const [record] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      loadQuery(context.queryClient, allGroupsQuery),
    ])
    return record
  },
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData ? loaderData.title : 'Discount', 'Discounts') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Discount not found"
      description="There's no discount with that ID. It may have been deleted."
      action={<ButtonLink to="/discounts">All discounts</ButtonLink>}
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
    // Another discount is another form.
    <div key={record.id} className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/discounts" variant="ghost" size="sm" className="-ml-2.5">
            All discounts
          </ButtonLink>
        }
        title={name}
        badges={
          <Badge tone={discountStatusTones[record.status]}>
            {discountStatusLabels[record.status]}
          </Badge>
        }
        description={`${describeDiscount(record)}. Used in ${formatCount(record.usedCount)} ${record.usedCount === 1 ? 'order' : 'orders'}.`}
        actions={
          <>
            <EndButton discount={record} />
            <DeleteButton
              name={name}
              description="One that was used in orders can't be deleted; end it instead."
              mutation={discountsResource.mutations.remove(record.id)}
              queryKey={recordQuery.queryKey}
              leave={() => navigate({ to: '/discounts', ignoreBlocker: true })}
            />
          </>
        }
      />
      <DiscountForm
        values={toDiscountForm(record)}
        submitLabel={save.isPending ? 'Saving' : 'Save changes'}
        saving={save.isPending}
        error={save.error}
        onSubmit={(values, reset) =>
          save.mutate(values, {
            onSuccess: (saved) => {
              reset(toDiscountForm(saved))
              toast.success(`Saved ${saved.title}.`)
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
  const canEdit = useCanEdit()
  // Stays mounted once it has ended, to still say that it did.
  if (!canEdit || discount.status === 'expired') return null
  return (
    <Button
      size="sm"
      disabled={end.isPending}
      onClick={() =>
        end.mutate(undefined, {
          onSuccess: () => toast.success(`Ended ${discount.title}.`),
          onError: (error) => toast.error(errorMessage(error)),
        })
      }
    >
      End now
    </Button>
  )
}
