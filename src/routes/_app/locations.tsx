import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { FormDialog } from '../../components/form-dialog'
import { FormCheckboxField, TextField } from '../../components/form-fields'
import { FormNumberField } from '../../components/number-input'
import { SimpleList } from '../../components/simple-list'
import { toast } from '../../components/toaster'
import { ListSkeleton } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { allLocationsQuery, locationsResource } from '../../features/inventory/api'
import { locationInputSchema } from '../../features/inventory/model'
import type { Location } from '../../features/inventory/model'
import { loadQuery } from '../../lib/route-loading'
import { useZodForm } from '../../lib/use-zod-form'
import { t } from '../../lib/text'

export const Route = createFileRoute('/_app/locations')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, allLocationsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(t('Địa điểm')) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-short" />,
  component: LocationsPage,
})

function LocationsPage() {
  const { data } = useSuspenseQuery(allLocationsQuery)
  return (
    <SimpleList
      needs={{ edit: 'settings.edit', remove: 'settings.edit' }}
      title={t('Địa điểm')}
      description={t('Kho và cửa hàng có chứa hàng. Đơn được giao từ nơi đầu tiên có đủ hàng.')}
      noun={t('địa điểm // noun')}
      rows={data.items}
      columns={[
        {
          id: 'name',
          header: t('Tên'),
          cell: ({ name }) => <span className="font-medium">{name}</span>,
        },
        {
          id: 'pickup',
          header: t('Nhận tại chỗ'),
          cell: ({ pickup }) => (pickup ? t('Có') : t('Không')),
        },
        { id: 'priority', header: t('Thứ tự'), align: 'right', cell: ({ priority }) => priority },
      ]}
      remove={locationsResource.mutations.remove}
      deleteDescription={t('Chỉ xóa được địa điểm chưa từng chứa hàng.')}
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
      toast.success(t('Đã lưu {name}.', { name }))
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
      title={location ? t('Sửa địa điểm') : t('Thêm địa điểm')}
      submitLabel={t('Lưu')}
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={t('Tên')}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <FormNumberField
        label={t('Thứ tự')}
        hint={t('Số nhỏ hơn được giao trước.')}
        error={errors.priority?.message}
        control={control}
        name="priority"
      />
      <FormCheckboxField
        label={t('Khách có thể đến nhận hàng ở đây')}
        control={control}
        name="pickup"
      />
    </FormDialog>
  )
}
