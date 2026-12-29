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
import { m } from '../../lib/text'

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
          toast.success(m.created_name({ name: saved.title }))
        },
      }),
  })

  return (
    <FormDialog
      title={m.collections_add_collection()}
      submitLabel={m.create_and_select()}
      wide
      pending={create.isPending}
      error={create.error}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={m.name()}
        autoComplete="off"
        error={errors.title?.message}
        {...register('title', {
          onChange: (event: { target: { value: string } }) => {
            if (!dirtyFields.handle) setValue('handle', toHandle(event.target.value))
          },
        })}
      />
      <TextField
        label={m.address_on_website()}
        autoComplete="off"
        hint={m.collections_last_part_of_collections_web()}
        error={errors.handle?.message}
        {...register('handle')}
      />
      <Controller
        control={control}
        name="included"
        render={({ field }) => (
          <ProductPicker
            label={m.collections_products_in_collection()}
            value={field.value}
            onValueChange={field.onChange}
          />
        )}
      />
      <p className="text-sm text-muted-foreground">
        {m.collections_to_add_products_by_conditions()}
      </p>
    </FormDialog>
  )
}

export const createCollection: QuickCreate<Collection> = {
  noun: m.noun_collection,
  dialog: (props) => <CollectionDialog {...props} />,
}
