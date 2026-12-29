import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { zonesResource } from '../../../features/shipping/api'
import { toZoneForm } from '../../../features/shipping/model'
import { ZoneForm } from './-components/zone-form'
import { withSeen } from '../../../lib/crud/seen'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/shipping_/$zoneId')({
  params: {
    parse: ({ zoneId }) => ({ zoneId: parseIdParam(zoneId) }),
    stringify: ({ zoneId }) => ({ zoneId: String(zoneId) }),
  },
  context: ({ params }) => ({ recordQuery: zonesResource.queries.detail(params.zoneId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData ? loaderData.name : t('Khu vực'), t('Vận chuyển')) }],
  }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy khu vực')}
      description={t('Không có khu vực nào với mã này. Có thể nó đã bị xóa.')}
      action={<ButtonLink to="/shipping">{t('Tất cả khu vực')}</ButtonLink>}
    />
  ),
  component: ZonePage,
})

function ZonePage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: record } = useSuspenseQuery(recordQuery)
  const navigate = Route.useNavigate()
  const save = useMutation(zonesResource.mutations.update(record.id))
  const name = record.name

  return (
    // Another zone is another form.
    <div key={record.id} className="max-w-short space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/shipping" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả khu vực')}
          </ButtonLink>
        }
        title={name}
        actions={
          <>
            <DeleteButton
              needs="settings.edit"
              name={name}
              description={t(
                'Khách ở đó sẽ không đặt giao hàng được nữa, trừ khi có khu vực khác bao gồm.',
              )}
              mutation={zonesResource.mutations.remove(record.id)}
              queryKey={recordQuery.queryKey}
              leave={() => navigate({ to: '/shipping', ignoreBlocker: true })}
            />
          </>
        }
      />
      <ZoneForm
        values={toZoneForm(record)}
        record={record}
        submitLabel={t('Lưu thay đổi')}
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toZoneForm(saved))
              toast.success(t('Đã lưu {name}.', { name: saved.name }))
            },
          })
        }
      />
    </div>
  )
}
