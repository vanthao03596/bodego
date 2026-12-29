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
import { t } from '../../../../lib/text'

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
        <FormSection title={t('Liên hệ')}>
          <TextField
            label={t('Tên')}
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={t('Người liên hệ')}
              autoComplete="off"
              error={errors.contactName?.message}
              {...register('contactName')}
            />
            <TextField
              label={t('Số điện thoại')}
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
            label={t('Địa chỉ')}
            autoComplete="off"
            error={errors.address?.message}
            {...register('address')}
          />
        </FormSection>
        <FormSection title={t('Mua hàng')}>
          <FormSelectField
            label={t('Hạn thanh toán')}
            hint={t('Điền sẵn vào đơn nhập mới.')}
            control={control}
            name="paymentTerms"
            options={paymentTermsOptions}
          />
          <TextareaField label={t('Ghi chú')} error={errors.note?.message} {...register('note')} />
          <FormCheckboxField
            label={t('Đang dùng')}
            hint={t('Bỏ chọn để không còn hiện khi tạo đơn nhập mới.')}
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
