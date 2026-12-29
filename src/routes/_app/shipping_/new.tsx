import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { BackLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { zonesResource } from '../../../features/shipping/api'
import { blankMethod } from '../../../features/shipping/model'
import type { ZoneForm as Values } from '../../../features/shipping/model'
import { shopCountry } from '../../../lib/region'
import { ZoneForm } from './-components/zone-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/shipping_/new')({
  head: () => ({ meta: [{ title: pageTitle(m.shipping_add_zone(), m.shipping()) }] }),
  pendingComponent: () => <RecordPending className="max-w-short" />,
  component: NewZonePage,
})

const blank = (): Values => ({
  name: '',
  regions: [{ country: shopCountry(), city: '' }],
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
        back={<BackLink to="/shipping">{m.shipping_all_zones()}</BackLink>}
        title={m.shipping_add_zone()}
      />
      <ZoneForm
        values={blank()}
        submitLabel={m.shipping_create_zone()}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(m.created_name({ name: saved.name }))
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
