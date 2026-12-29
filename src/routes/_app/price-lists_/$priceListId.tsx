import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { allChannelsQuery } from '../../../features/channels/api'
import { allGroupsQuery } from '../../../features/customers/api'
import { priceListsResource } from '../../../features/price-lists/api'
import { toPriceListForm } from '../../../features/price-lists/model'
import { PriceListForm } from './-components/price-list-form'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/price-lists_/$priceListId')({
  params: {
    parse: ({ priceListId }) => ({ priceListId: parseIdParam(priceListId) }),
    stringify: ({ priceListId }) => ({ priceListId: String(priceListId) }),
  },
  context: ({ params }) => ({ recordQuery: priceListsResource.queries.detail(params.priceListId) }),
  loader: async ({ context }) => {
    const [record] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      loadQuery(context.queryClient, allChannelsQuery),
      loadQuery(context.queryClient, allGroupsQuery),
    ])
    return record
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: pageTitle(loaderData ? loaderData.name : t('Bảng giá // one'), t('Bảng giá')) },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy bảng giá')}
      description={t('Không có bảng giá nào với mã này. Có thể nó đã bị xóa.')}
      action={<ButtonLink to="/price-lists">{t('Tất cả bảng giá')}</ButtonLink>}
    />
  ),
  component: PriceListPage,
})

function PriceListPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: record } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(priceListsResource.mutations.update(record.id))
  const name = record.name

  return (
    // Another price list is another form.
    <div key={record.id} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/price-lists" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả bảng giá')}
          </ButtonLink>
        }
        title={name}
        actions={
          <DeleteButton
            needs="discounts.edit"
            name={name}
            description={t('Khách sẽ trả theo giá gốc trở lại. Đơn đã đặt vẫn giữ giá cũ.')}
            mutation={priceListsResource.mutations.remove(record.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/price-lists', ignoreBlocker: true })}
          />
        }
      />
      <PriceListForm
        values={toPriceListForm(record)}
        record={record}
        submitLabel={t('Lưu thay đổi')}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toPriceListForm(saved))
              toast.success(t('Đã lưu {name}.', { name: saved.name }))
            },
          })
        }
      />
    </div>
  )
}
