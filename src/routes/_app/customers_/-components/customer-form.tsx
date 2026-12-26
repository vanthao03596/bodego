import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { FormCheckboxField, ChoiceField, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormFooter, FormSection } from '../../../../components/record'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import { AddressFields } from '../../../../features/customers/address-fields'
import { GroupsField } from '../../../../features/customers/groups-field'
import {
  customerFormSchema,
  customerStateLabels,
  customerStates,
  toAddressForm,
} from '../../../../features/customers/model'
import type {
  Customer,
  CustomerForm as Values,
  CustomerInput,
} from '../../../../features/customers/model'

interface CustomerFormProps {
  values: Values
  /** The one being edited. */
  record?: Customer
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: CustomerInput,
    changes: Partial<CustomerInput>,
    reset: (saved: Values) => void,
    opened: Customer | undefined,
  ) => void
}

export function CustomerForm({
  values,
  record,
  submitLabel,
  saving,
  error,
  onSubmit,
}: CustomerFormProps) {
  const canEdit = useCan('customers.edit')
  const {
    register,
    control,
    submit,
    discard,
    setValue,
    getValues,
    formState: { errors, isDirty },
  } = useZodForm({ schema: customerFormSchema, values, record, serverError: error, onSubmit })
  const addresses = useFieldArray({ control, name: 'addresses', keyName: 'key' })
  const typed = useWatch({ control, name: 'addresses' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
      >
        <div className="min-w-0 space-y-6">
          <FormSection title="Liên hệ">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Họ"
                autoComplete="off"
                error={errors.lastName?.message}
                {...register('lastName')}
              />
              <TextField
                label="Tên"
                autoComplete="off"
                error={errors.firstName?.message}
                {...register('firstName')}
              />
              <TextField
                label="Email"
                type="email"
                autoComplete="off"
                error={errors.email?.message}
                {...register('email')}
              />
              <TextField
                label="Số điện thoại"
                type="tel"
                autoComplete="off"
                error={errors.phone?.message}
                {...register('phone')}
              />
            </div>
          </FormSection>
          <FormSection title="Địa chỉ" description="Đơn mới dùng sẵn địa chỉ mặc định.">
            {addresses.fields.map((address, index) => {
              const name = index === 0 ? 'Địa chỉ mặc định' : `Địa chỉ ${index + 1}`
              return (
                <fieldset
                  key={address.key}
                  className="grid min-w-0 gap-3 border-b border-divider pb-4"
                >
                  <legend className="sr-only">{name}</legend>
                  <div className="flex min-h-8 items-center gap-2">
                    <p className="flex-1 text-sm font-medium">{name}</p>
                    {index > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => addresses.move(index, 0)}>
                        Đặt làm mặc định
                      </Button>
                    )}
                    {addresses.fields.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Bỏ ${name.toLowerCase()}`}
                        onClick={() => addresses.remove(index)}
                      >
                        <CloseIcon />
                      </Button>
                    )}
                  </div>
                  <AddressFields
                    register={(field) => register(`addresses.${index}.${field}`)}
                    errors={errors.addresses?.[index]}
                    value={typed[index] ?? toAddressForm(null)}
                    onChange={(fields) =>
                      setValue(
                        `addresses.${index}`,
                        { ...getValues(`addresses.${index}`), ...fields },
                        { shouldDirty: true },
                      )
                    }
                  />
                </fieldset>
              )
            })}
            <Button
              size="sm"
              className="justify-self-start"
              onClick={() => addresses.append(toAddressForm(null))}
            >
              <PlusIcon />
              Thêm địa chỉ
            </Button>
          </FormSection>
        </div>
        <div className="min-w-0 space-y-6">
          <FormSection title="Tài khoản">
            <Controller
              control={control}
              name="state"
              render={({ field: { onChange, ...field } }) => (
                <ChoiceField
                  label="Trạng thái"
                  options={customerStates}
                  labels={customerStateLabels}
                  onValueChange={onChange}
                  {...field}
                />
              )}
            />
            <FormCheckboxField
              label="Đồng ý nhận quảng cáo"
              control={control}
              name="acceptsMarketing"
            />
          </FormSection>
          <FormSection
            title="Nhóm"
            description="Nhóm có đặt số đơn sẽ gồm cả những khách đã đạt số đơn đó."
          >
            <Controller
              control={control}
              name="groupIds"
              render={({ field }) => (
                <GroupsField label="Nhóm" value={field.value} onValueChange={field.onChange} />
              )}
            />
          </FormSection>
        </div>
      </fieldset>
      <FormFooter
        needs="customers.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        onDiscard={discard}
      />
    </form>
  )
}
