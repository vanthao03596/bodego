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

interface SupplierFormProps {
  values: Values
  /** The one being edited. */
  record?: Supplier
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: SupplierInput,
    changes: Partial<SupplierInput>,
    reset: (saved: Values) => void,
    opened: Supplier | undefined,
  ) => void
}

export function SupplierForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: SupplierFormProps) {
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
        <FormSection title="Liên hệ">
          <TextField
            label="Tên"
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Người liên hệ"
              autoComplete="off"
              error={errors.contactName?.message}
              {...register('contactName')}
            />
            <TextField
              label="Số điện thoại"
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
            label="Địa chỉ"
            autoComplete="off"
            error={errors.address?.message}
            {...register('address')}
          />
        </FormSection>
        <FormSection title="Mua hàng">
          <FormSelectField
            label="Hạn thanh toán"
            hint="Điền sẵn vào đơn nhập mới."
            control={control}
            name="paymentTerms"
            options={paymentTermsOptions}
          />
          <TextareaField label="Ghi chú" error={errors.note?.message} {...register('note')} />
          <FormCheckboxField
            label="Đang dùng"
            hint="Bỏ chọn để không còn hiện khi tạo đơn nhập mới."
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
