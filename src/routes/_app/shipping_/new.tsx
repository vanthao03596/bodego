import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { zonesResource } from '../../../features/shipping/api'
import { blankMethod } from '../../../features/shipping/model'
import type { ZoneForm as Values } from '../../../features/shipping/model'
import { ZoneForm } from '../../../features/shipping/zone-form'

export const Route = createFileRoute('/_app/shipping_/new')({
  head: () => ({ meta: [{ title: pageTitle('New zone', 'Shipping') }] }),
  pendingComponent: RecordPending,
  component: NewZonePage,
})

const blank: Values = {
  name: '',
  regions: [{ country: 'VN', city: '' }],
  methods: [blankMethod],
}

function NewZonePage() {
  const navigate = Route.useNavigate()
  const create = useMutation(zonesResource.mutations.create())
  // Stays locked after a successful save, until the navigation away unmounts the form.
  const saving = create.isPending || create.isSuccess

  return (
    <div className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/shipping" variant="ghost" size="sm" className="-ml-2.5">
            All zones
          </ButtonLink>
        }
        title="New zone"
      />
      <ZoneForm
        values={blank}
        submitLabel={saving ? 'Creating' : 'Create zone'}
        saving={saving}
        error={create.error}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: async (saved) => {
              toast.success(`Created ${saved.name}.`)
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
