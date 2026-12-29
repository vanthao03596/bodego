import { useMutation } from '@tanstack/react-query'

import { FormDateField } from '../../../../components/date-field'
import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { FormSelectField, TextField, TextareaField } from '../../../../components/form-fields'
import { purchaseOrdersResource } from '../../../../features/purchase-orders/api'
import {
  purchaseDetailsSchema,
  toPurchaseDetails,
} from '../../../../features/purchase-orders/model'
import type { PurchaseOrder } from '../../../../features/purchase-orders/model'
import { paymentTermsOptions } from '../../../../features/suppliers/model'
import { withSeen } from '../../../../lib/crud/seen'
import { useZodForm } from '../../../../lib/use-zod-form'
import { m } from '../../../../lib/text'

/** The papers of an order: what can still change once it's ordered. */
export function DetailsDialog({ order, onClose }: { order: PurchaseOrder; onClose: () => void }) {
  const save = useMutation(purchaseOrdersResource.mutations.update(order.id))
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: purchaseDetailsSchema,
    values: toPurchaseDetails(order),
    record: order,
    serverError: save.error,
    onSubmit: (_values, changes, _reset, opened) =>
      save.mutate(
        withSeen(changes, opened),
        closeWith(onClose, m.saved_name({ name: order.name })),
      ),
  })
  return (
    <FormDialog
      title={m.edit_name({ name: order.name })}
      submitLabel={m.save()}
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={m.reference()}
        autoComplete="off"
        error={errors.reference?.message}
        {...register('reference')}
      />
      <FormDateField label={m.expected_date()} control={control} name="expectedOn" />
      <FormSelectField
        label={m.payment_terms()}
        control={control}
        name="paymentTerms"
        options={paymentTermsOptions}
      />
      <TextareaField label={m.note()} error={errors.note?.message} {...register('note')} />
    </FormDialog>
  )
}
