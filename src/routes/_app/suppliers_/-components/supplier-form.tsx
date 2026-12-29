import {
  FormCheckboxField,
  FormSelectField,
  TextField,
  TextareaField,
} from '../../../../components/form-fields'
import { FormFooter, FormSection } from '../../../../components/record'
import { paymentTermsOptions, supplierFormSchema } from '../../../../features/suppliers/model'
import type {
  Supplier,
  SupplierForm as Values,
  SupplierInput,
} from '../../../../features/suppliers/model'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import type { RecordFormProps } from '../../../../lib/use-zod-form'
import { m } from '../../../../lib/text'

export function SupplierForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: RecordFormProps<Values, SupplierInput, Supplier>) {
  const canEdit = useCan('purchases.edit')
  const {
    register,
    control,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({ schema: supplierFormSchema, values, record, serverError: error, onSubmit })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-page lg:grid-cols-aside"
      >
        <FormSection title={m.contact()}>
          <TextField
            label={m.name()}
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={m.contact_person()}
              autoComplete="off"
              error={errors.contactName?.message}
              {...register('contactName')}
            />
            <TextField
              label={m.phone_number()}
              type="tel"
              autoComplete="off"
              error={errors.phone?.message}
              {...register('phone')}
            />
          </div>
          <TextField
            label="Email"
            type="email"
            autoComplete="off"
            error={errors.email?.message}
            {...register('email')}
          />
          <TextField
            label={m.address()}
            autoComplete="off"
            error={errors.address?.message}
            {...register('address')}
          />
        </FormSection>
        <FormSection title={m.suppliers_buying()}>
          <FormSelectField
            label={m.payment_terms()}
            hint={m.suppliers_filled_in_on_new_purchase()}
            control={control}
            name="paymentTerms"
            options={paymentTermsOptions}
          />
          <TextareaField label={m.note()} error={errors.note?.message} {...register('note')} />
          <FormCheckboxField
            label={m.active()}
            hint={m.suppliers_turn_this_off_to_hide()}
            control={control}
            name="active"
          />
        </FormSection>
      </fieldset>
      <FormFooter
        needs="purchases.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        onDiscard={discard}
      />
    </form>
  )
}
