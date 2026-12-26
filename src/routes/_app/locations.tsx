import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { Controller } from 'react-hook-form'

import { FormDialog } from '../../components/form-dialog'
import { FormCheckboxField, TextField } from '../../components/form-fields'
import { NumberField } from '../../components/number-input'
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
  head: () => ({ meta: [{ title: pageTitle('Địa điểm') }] }),
  pendingComponent: () => <ListSkeleton />,
  component: LocationsPage,
})

function LocationsPage() {
  const { data } = useSuspenseQuery(allLocationsQuery)
  return (
    <SimpleList
      needs={{ edit: 'settings.edit', remove: 'settings.edit' }}
      title="Địa điểm"
      description="Kho và cửa hàng có chứa hàng. Đơn được giao từ nơi đầu tiên có đủ hàng."
      noun="địa điểm"
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: 'Tên',
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        { id: 'pickup', header: 'Nhận tại chỗ', cell: ({ pickup }) => (pickup ? 'Có' : 'Không') },
        { id: 'priority', header: 'Thứ tự', align: 'right', cell: ({ priority }) => priority },
      ]}
      remove={locationsResource.mutations.remove}
      deleteDescription="Chỉ xóa được địa điểm chưa từng chứa hàng."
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
      toast.success(`Đã lưu ${name}.`)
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
      title={location ? 'Sửa địa điểm' : 'Thêm địa điểm'}
      submitLabel="Lưu"
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label="Tên"
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <Controller
        control={control}
        name="priority"
        render={({ field: { value, onChange, onBlur, ref } }) => (
          <NumberField
            label="Thứ tự"
            hint="Số nhỏ hơn được giao trước."
            error={errors.priority?.message}
            value={Number.isNaN(value) ? '' : String(value)}
            onValueChange={(text) => onChange(text === '' ? NaN : Number(text))}
            onBlur={onBlur}
            ref={ref}
          />
        )}
      />
      <FormCheckboxField label="Khách có thể đến nhận hàng ở đây" control={control} name="pickup" />
    </FormDialog>
  )
}
