import { useMutation } from '@tanstack/react-query'

import { FormDialog } from '../../components/form-dialog'
import { FormSelectField, TextField } from '../../components/form-fields'
import type { QuickCreate } from '../../components/quick-create'
import { toast } from '../../components/toaster'
import { useZodForm } from '../../lib/use-zod-form'
import { suppliersResource } from './api'
import { blankSupplier, paymentTermsOptions, supplierFormSchema } from './model'
import type { Supplier } from './model'
import { m } from '../../lib/text'

/** The few things to know about a new supplier. The rest is on its page. */
function SupplierDialog({
  text,
  onClose,
  onSaved,
}: {
  text: string
  onClose: () => void
  onSaved: (supplier: Supplier) => void
}) {
  const create = useMutation(suppliersResource.mutations.create())
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: supplierFormSchema,
    values: { ...blankSupplier, name: text },
    serverError: create.error,
    onSubmit: (values) =>
      create.mutate(values, {
        onSuccess: (saved) => {
          onClose()
          onSaved(saved)
          toast.success(m.saved_name({ name: saved.name }))
        },
      }),
  })
  return (
    <FormDialog
      title={m.suppliers_add_supplier()}
      submitLabel={m.save()}
      pending={create.isPending}
      error={create.error}
      disabled={!isDirty && !text}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={m.name()}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <TextField
        label={m.phone_number()}
        type="tel"
        autoComplete="off"
        error={errors.phone?.message}
        {...register('phone')}
      />
      <FormSelectField
        label={m.payment_terms()}
        control={control}
        name="paymentTerms"
        options={paymentTermsOptions}
      />
    </FormDialog>
  )
}

export const createSupplier: QuickCreate<Supplier> = {
  noun: m.noun_supplier,
  dialog: (props) => <SupplierDialog {...props} />,
}
