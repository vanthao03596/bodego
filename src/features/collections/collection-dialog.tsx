import { useMutation } from '@tanstack/react-query'
import { Controller } from 'react-hook-form'

import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import type { QuickCreate } from '../../components/quick-create'
import { toast } from '../../components/toaster'
import { useZodForm } from '../../lib/use-zod-form'
import { toHandle } from '../products/model'
import { collectionsResource } from './api'
import { collectionFormSchema, toCollectionInput } from './model'
import type { Collection } from './model'
import { ProductPicker } from './product-picker'
import { t } from '../../lib/text'

/** A new collection of products picked by hand. Conditions are on the collection's page. */
function CollectionDialog({
  text,
  onClose,
  onSaved,
}: {
  text: string
  onClose: () => void
  onSaved: (collection: Collection) => void
}) {
  const create = useMutation(collectionsResource.mutations.create())
  const {
    register,
    control,
    submit,
    setValue,
    formState: { errors, dirtyFields },
  } = useZodForm({
    schema: collectionFormSchema,
    values: {
      title: text,
      handle: toHandle(text),
      matchType: 'all',
      conditions: [],
      included: [],
      excluded: [],
      products: [],
    },
    serverError: create.error,
    onSubmit: (values) =>
      create.mutate(toCollectionInput(values), {
        onSuccess: (saved) => {
          onClose()
          onSaved(saved)
          toast.success(t('Đã tạo {name}.', { name: saved.title }))
        },
      }),
  })

  return (
    <FormDialog
      title={t('Thêm bộ sưu tập')}
      submitLabel={t('Tạo và chọn')}
      wide
      pending={create.isPending}
      error={create.error}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={t('Tên')}
        autoComplete="off"
        error={errors.title?.message}
        {...register('title', {
          onChange: (event: { target: { value: string } }) => {
            if (!dirtyFields.handle) setValue('handle', toHandle(event.target.value))
          },
        })}
      />
      <TextField
        label={t('Đường dẫn')}
        autoComplete="off"
        hint={t('Phần cuối trong địa chỉ web của bộ sưu tập.')}
        error={errors.handle?.message}
        {...register('handle')}
      />
      <Controller
        control={control}
        name="included"
        render={({ field }) => (
          <ProductPicker
            label={t('Sản phẩm trong bộ sưu tập')}
            value={field.value}
            onValueChange={field.onChange}
          />
        )}
      />
      <p className="text-sm text-muted-foreground">
        {t('Muốn tự động thêm sản phẩm theo điều kiện, mở trang của bộ sưu tập sau khi tạo.')}
      </p>
    </FormDialog>
  )
}

/** For a picker of collections. */
export const createCollection: QuickCreate<Collection> = {
  noun: t('bộ sưu tập // noun'),
  dialog: (props) => <CollectionDialog {...props} />,
}
