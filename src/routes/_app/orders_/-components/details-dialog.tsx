import { useMutation } from '@tanstack/react-query'
import { useWatch } from 'react-hook-form'
import { z } from 'zod'

import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { FormCheckboxField, TextField, TextareaField } from '../../../../components/form-fields'
import { useZodForm } from '../../../../lib/use-zod-form'
import { AddressFields } from '../../../../features/customers/address-fields'
import { addressFormSchema, toAddressForm } from '../../../../features/customers/model'
import type { AddressForm } from '../../../../features/customers/model'
import { ordersResource } from '../../../../features/orders/api'
import type { Order } from '../../../../features/orders/model'

const formSchema = z.object({
  email: z.union([z.literal(''), z.email('Nhập địa chỉ email hợp lệ.')]),
  phone: z.string().trim().max(30, 'Nhập tối đa 30 ký tự.'),
  note: z.string().trim().max(1000, 'Nhập tối đa 1.000 ký tự.'),
  shippingAddress: addressFormSchema,
  separateBilling: z.boolean(),
  billingAddress: addressFormSchema,
})

/** Corrects what was typed wrong on a placed order. The customer's own record stays as it is. */
export function DetailsDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const update = useMutation(ordersResource.mutations.update(order.id))
  const {
    register,
    control,
    submit,
    setValue,
    getValues,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: formSchema,
    values: {
      email: order.email ?? '',
      phone: order.phone ?? '',
      note: order.note ?? '',
      shippingAddress: toAddressForm(order.shippingAddress),
      separateBilling: order.billingAddress !== null,
      billingAddress: toAddressForm(order.billingAddress),
    },
    serverError: update.error,
    onSubmit: (values, { separateBilling, ...changes }) => {
      if (!values.separateBilling) {
        // Nothing to say about billing, unless there was another address until now.
        delete changes.billingAddress
        if (separateBilling === false) changes.billingAddress = values.shippingAddress
      }
      update.mutate(changes, closeWith(onClose, 'Đã lưu thay đổi.'))
    },
  })
  const [separateBilling, shippingAddress, billingAddress] = useWatch({
    control,
    name: ['separateBilling', 'shippingAddress', 'billingAddress'],
  })
  const setAddress = (name: 'shippingAddress' | 'billingAddress', fields: Partial<AddressForm>) =>
    setValue(name, { ...getValues(name), ...fields }, { shouldDirty: true })

  return (
    <FormDialog
      title="Sửa liên hệ, địa chỉ và ghi chú"
      submitLabel="Lưu"
      wide
      pending={update.isPending}
      error={update.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Chỉ áp dụng cho đơn này. Giá không đổi.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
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
      {order.shippingAddress && (
        <fieldset className="grid min-w-0 gap-3">
          <legend className="mb-2 text-sm font-medium">Địa chỉ giao hàng</legend>
          <AddressFields
            register={(field) => register(`shippingAddress.${field}`)}
            errors={errors.shippingAddress}
            value={shippingAddress}
            onChange={(fields) => setAddress('shippingAddress', fields)}
          />
        </fieldset>
      )}
      <FormCheckboxField label="Địa chỉ thanh toán khác" control={control} name="separateBilling" />
      {separateBilling && (
        <fieldset className="grid min-w-0 gap-3">
          <legend className="mb-2 text-sm font-medium">Địa chỉ thanh toán</legend>
          <AddressFields
            register={(field) => register(`billingAddress.${field}`)}
            errors={errors.billingAddress}
            value={billingAddress}
            onChange={(fields) => setAddress('billingAddress', fields)}
          />
        </fieldset>
      )}
      <TextareaField label="Ghi chú" rows={3} error={errors.note?.message} {...register('note')} />
    </FormDialog>
  )
}
