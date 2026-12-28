import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { DataTable } from '../../components/data-table'
import { PlusIcon } from '../../components/icons'
import { ButtonLink, RowLink } from '../../components/links'
import { EmptyState, ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allZonesQuery } from '../../features/shipping/api'
import { describeMethod, describeRegions } from '../../features/shipping/model'
import { useCan } from '../../lib/auth/auth'
import { loadQuery } from '../../lib/route-loading'
import { t } from '../../lib/text'

export const Route = createFileRoute('/_app/shipping')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allZonesQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Vận chuyển')) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: ShippingPage,
})

function ShippingPage() {
  const { data } = useSuspenseQuery(allZonesQuery)
  const canEdit = useCan('settings.edit')
  return (
    <div className="max-w-short space-y-page">
      <PageHeader
        title={t('Vận chuyển')}
        description={t('Nơi bạn giao hàng và phí giao.')}
        actions={
          canEdit && (
            <ButtonLink to="/shipping/new" variant="primary">
              <PlusIcon />
              {t('Thêm khu vực')}
            </ButtonLink>
          )
        }
      />
      {data.items.length === 0 ? (
        <EmptyState
          title={t('Chưa có khu vực giao hàng')}
          description={t('Chưa có khu vực thì không đặt được đơn có hàng cần giao.')}
        />
      ) : (
        <DataTable
          caption={t('Khu vực giao hàng')}
          rows={data.items}
          rowKey={(zone) => zone.id}
          columns={[
            {
              id: 'name',
              header: t('Khu vực'),
              cell: (zone) => (
                <RowLink to="/shipping/$zoneId" params={{ zoneId: zone.id }}>
                  {zone.name}
                </RowLink>
              ),
            },
            { id: 'regions', phone: 'plain', header: t('Nơi giao'), cell: describeRegions },
            {
              id: 'methods',
              phone: 'plain',
              header: t('Phương thức'),
              cell: (zone) => (
                <ul>
                  {zone.methods.map((method) => (
                    <li key={method.id}>{describeMethod(method)}</li>
                  ))}
                </ul>
              ),
            },
          ]}
        />
      )}
    </div>
  )
}
