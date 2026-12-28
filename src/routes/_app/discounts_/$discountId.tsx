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
import { DiscountForm } from './-components/discount-form'
import type { Discount } from '../../../features/discounts/model'
import { withSeen } from '../../../lib/crud/seen'
import { useCan } from '../../../lib/auth/auth'
import { formatCount } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { errorMessage } from '../../../lib/utils'
import { t } from '../../../lib/text'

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
    meta: [
      { title: pageTitle(loaderData ? loaderData.title : t('Khuyến mãi // one'), t('Khuyến mãi')) },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy khuyến mãi')}
      description={t('Không có khuyến mãi nào với mã này. Có thể nó đã bị xóa.')}
      action={<ButtonLink to="/discounts">{t('Tất cả khuyến mãi')}</ButtonLink>}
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
    <div key={record.id} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/discounts" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả khuyến mãi')}
          </ButtonLink>
        }
        title={name}
        badges={
          <Badge tone={discountStatusTones[record.status]}>
            {discountStatusLabels[record.status]}
          </Badge>
        }
        description={t('{discount}. Đã dùng trong {count} đơn hàng.', {
          discount: describeDiscount(record),
          count: formatCount(record.usedCount),
        })}
        actions={
          <>
            <EndButton discount={record} />
            <DeleteButton
              needs="discounts.edit"
              name={name}
              description={t('Không xóa được khuyến mãi đã dùng trong đơn hàng; hãy kết thúc nó.')}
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
        submitLabel={t('Lưu thay đổi')}
        saving={save.isPending}
        error={save.error}
        onSubmit={(values, reset, opened) =>
          save.mutate(withSeen(values, opened), {
            onSuccess: (saved) => {
              reset(toDiscountForm(saved))
              toast.success(t('Đã lưu {name}.', { name: saved.title }))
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
          onSuccess: () => toast.success(t('Đã kết thúc {name}.', { name: discount.title })),
          onError: (error) => toast.error(errorMessage(error)),
        })
      }
    >
      {t('Kết thúc ngay')}
    </Button>
  )
}
