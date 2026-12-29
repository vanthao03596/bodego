import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { zonesResource } from '../../../features/shipping/api'
import { blankMethod } from '../../../features/shipping/model'
import type { ZoneForm as Values } from '../../../features/shipping/model'
import { shopRegion } from '../../../lib/region'
import { ZoneForm } from './-components/zone-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/shipping_/new')({
  head: () => ({ meta: [{ title: pageTitle(t('Thêm khu vực'), t('Vận chuyển')) }] }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  component: NewZonePage,
})

const blank = (): Values => ({
  name: '',
  regions: [{ country: shopRegion().region.country, city: '' }],
  methods: [blankMethod],
})

function NewZonePage() {
  const navigate = Route.useNavigate()
  const create = useMutation(zonesResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="max-w-short space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/shipping" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả khu vực')}
          </ButtonLink>
        }
        title={t('Thêm khu vực')}
      />
      <ZoneForm
        values={blank()}
        submitLabel={t('Tạo khu vực')}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(t('Đã tạo {name}.', { name: saved.name }))
              await navigate({
                to: '/shipping/$zoneId',
                params: { zoneId: saved.id },
                replace: true,
                ignoreBlocker: true,
              })
            },
          })
        }
      />
    </div>
  )
}
