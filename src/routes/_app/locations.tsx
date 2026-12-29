import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { FormDialog } from '../../components/form-dialog'
import { FormCheckboxField, TextField } from '../../components/form-fields'
import { FormNumberField } from '../../components/number-input'
import { SimpleList, nameColumn } from '../../components/simple-list'
import { toast } from '../../components/toaster'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allLocationsQuery, locationsResource } from '../../features/inventory/api'
import { locationInputSchema } from '../../features/inventory/model'
import type { Location } from '../../features/inventory/model'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { m } from '../../lib/text'

export const Route = createFileRoute('/_app/locations')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allLocationsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.locations()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: LocationsPage,
})

function LocationsPage() {
  const { data } = useSuspenseQuery(allLocationsQuery)
  return (
    <SimpleList
      needs={{ edit: 'settings.edit', remove: 'settings.edit' }}
      title={m.locations()}
      description={m.locations_warehouses_and_shops_with_stock()}
      noun={m.noun_location}
      rows={data.items}
      columns={[
        nameColumn,
        {
          id: 'pickup',
          header: m.locations_pickup(),
          cell: ({ pickup }) => (pickup ? m.yes() : m.no()),
        },
        {
          id: 'priority',
          header: m.locations_priority(),
          align: 'right',
          cell: ({ priority }) => priority,
        },
      ]}
      remove={locationsResource.mutations.remove}
      deleteDescription={m.locations_only_location_that_has_never()}
      form={(location, onClose) => <LocationDialog location={location} onClose={onClose} />}
    />
  )
}

function LocationDialog({ location, onClose }: { location: Location | null; onClose: () => void }) {
  const create = useMutation(locationsResource.mutations.create())
  const update = useMutation(locationsResource.mutations.update(location?.id ?? 0))
  const save = location ? update : create
  const done = {
    onSuccess: ({ name }: Location) => {
      onClose()
      toast.success(m.saved_name({ name }))
    },
  }
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: locationInputSchema,
    values: {
      name: location?.name ?? '',
      priority: String(location?.priority ?? 100),
      pickup: location?.pickup ?? false,
    },
    serverError: save.error,
    onSubmit: (values, changes) =>
      location ? update.mutate(changes, done) : create.mutate(values, done),
  })

  return (
    <FormDialog
      title={location ? m.locations_edit_location() : m.locations_add_location()}
      submitLabel={m.save()}
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={m.name()}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <FormNumberField
        label={m.locations_priority()}
        hint={m.locations_lower_numbers_ship_first()}
        control={control}
        name="priority"
      />
      <FormCheckboxField
        label={m.locations_customers_can_pick_up_orders()}
        control={control}
        name="pickup"
      />
    </FormDialog>
  )
}
