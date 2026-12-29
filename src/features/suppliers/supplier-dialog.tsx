import { useMutation } from '@tanstack/react-query'

import { FormDialog } from '../../components/form-dialog'
import { FormSelectField, TextField } from '../../components/form-fields'
import type { QuickCreate } from '../../components/quick-create'
import { toast } from '../../components/toaster'
import { useZodForm } from '../../lib/use-zod-form'
import { suppliersResource } from './api'
import { blankSupplier, paymentTermsOptions, supplierFormSchema } from './model'
import type { Supplier } from './model'
import { t } from '../../lib/text'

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
          toast.success(t('Đã lưu {name}.', { name: saved.name }))
        },
      }),
  })
  return (
    <FormDialog
      title={t('Thêm nhà cung cấp')}
      submitLabel={t('Lưu')}
      pending={create.isPending}
      error={create.error}
      disabled={!isDirty && !text}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label={t('Tên')}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <TextField
        label={t('Số điện thoại')}
        type="tel"
        autoComplete="off"
        error={errors.phone?.message}
        {...register('phone')}
      />
      <FormSelectField
        label={t('Hạn thanh toán')}
        control={control}
        name="paymentTerms"
        options={paymentTermsOptions}
      />
    </FormDialog>
  )
}

/** For a picker of suppliers. */
export const createSupplier: QuickCreate<Supplier> = {
  noun: t('nhà cung cấp // noun'),
  dialog: (props) => <SupplierDialog {...props} />,
}
