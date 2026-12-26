import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { FormDialog } from '../../components/form-dialog'
import { FormCheckboxField, TextField } from '../../components/form-fields'
import { SimpleList } from '../../components/simple-list'
import { toast } from '../../components/toaster'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allLocationsQuery, locationsResource } from '../../features/inventory/api'
import { locationInputSchema } from '../../features/inventory/model'
import type { Location } from '../../features/inventory/model'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'

export const Route = createFileRoute('/_app/locations')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allLocationsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle('Locations') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: LocationsPage,
})

function LocationsPage() {
  const { data } = useSuspenseQuery(allLocationsQuery)
  return (
    <SimpleList
      title="Locations"
      description="Warehouses and shops that hold stock. An order ships from the first one that has everything."
      noun="location"
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: 'Name',
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        { id: 'pickup', header: 'Pickup', cell: ({ pickup }) => (pickup ? 'Yes' : 'No') },
        { id: 'priority', header: 'Order', align: 'right', cell: ({ priority }) => priority },
      ]}
      remove={locationsResource.mutations.remove}
      deleteDescription="Only a location that never held stock can be deleted."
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
      toast.success(`Saved ${name}.`)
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
      priority: location?.priority ?? 100,
      pickup: location?.pickup ?? false,
    },
    serverError: save.error,
    onSubmit: (values, changes) =>
      location ? update.mutate(changes, done) : create.mutate(values, done),
  })

  return (
    <FormDialog
      title={location ? 'Edit location' : 'New location'}
      submitLabel="Save"
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label="Name"
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <TextField
        label="Order"
        type="number"
        hint="Lower numbers ship first."
        error={errors.priority?.message}
        {...register('priority', { valueAsNumber: true })}
      />
      <FormCheckboxField
        label="Customers can collect orders here"
        control={control}
        name="pickup"
      />
    </FormDialog>
  )
}
