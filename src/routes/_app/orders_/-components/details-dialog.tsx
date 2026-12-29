import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useWatch } from 'react-hook-form'
import { z } from 'zod'

import { FormDialog, closeWith } from '../../../../components/form-dialog'
import {
  FormCheckboxField,
  FormSelectField,
  TextField,
  TextareaField,
} from '../../../../components/form-fields'
import { shopRegion } from '../../../../lib/region'
import { useZodForm } from '../../../../lib/use-zod-form'
import { AddressFields } from '../../../../features/customers/address-fields'
import {
  addressFormSchema,
  askForPart,
  hiddenAddress,
  isSameAddress,
  missingFromAddress,
  phoneFormSchema,
  toAddressForm,
  toPhoneForm,
} from '../../../../features/customers/model'
import type { AddressForm } from '../../../../features/customers/model'
import { ordersResource } from '../../../../features/orders/api'
import type { Order } from '../../../../features/orders/model'
import { languageOptions } from '../../../../features/regional/api'
import { languages, t } from '../../../../lib/text'

const fields = z.object({
  email: z.union([z.literal(''), z.email(t('Nhập địa chỉ email hợp lệ.'))]),
  phone: phoneFormSchema,
  language: z.enum(languages),
  note: z.string().trim().max(1000, t('Nhập tối đa 1.000 ký tự.')),
  shippingAddress: addressFormSchema,
  separateBilling: z.boolean(),
  billingAddress: addressFormSchema,
})
const formSchema = z
  .custom<z.input<typeof fields>>()
  .transform((form) =>
    form.separateBilling ? form : { ...form, billingAddress: hiddenAddress(form.billingAddress) },
  )
  .pipe(fields)

/** Every order has its own copy, also when the customer gave one address for both. */
const hasOwnBilling = ({ shippingAddress, billingAddress }: Order) =>
  billingAddress !== null &&
  !(shippingAddress && isSameAddress(toAddressForm(shippingAddress), toAddressForm(billingAddress)))

/** An address that's being corrected has to be one that a parcel can go to. */
const schemaFor = (order: Order) =>
  formSchema.superRefine(({ shippingAddress }, context) => {
    if (
      !order.shippingAddress ||
      !order.fulfillmentOrders.some(({ deliveryMethod }) => deliveryMethod === 'shipping') ||
      isSameAddress(shippingAddress, toAddressForm(order.shippingAddress))
    )
      return
    for (const field of missingFromAddress(shippingAddress)) {
      context.addIssue({
        code: 'custom',
        path: ['shippingAddress', field],
        message: askForPart(shippingAddress.country || shopRegion().region.country, field),
      })
    }
  })

/** Corrects what was typed wrong on a placed order. The customer's own record stays as it is. */
export function DetailsDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const [schema] = useState(() => schemaFor(order))
  const update = useMutation(ordersResource.mutations.update(order.id))
  const {
    register,
    control,
    submit,
    setValue,
    getValues,
    formState: { errors, isDirty },
  } = useZodForm({
    schema,
    values: {
      email: order.email ?? '',
      phone: toPhoneForm(order.phone),
      language: order.language,
      note: order.note ?? '',
      shippingAddress: toAddressForm(order.shippingAddress),
      separateBilling: hasOwnBilling(order),
      billingAddress: toAddressForm(order.billingAddress),
    },
    serverError: update.error,
    onSubmit: (values, { separateBilling, ...changes }) => {
      if (!values.separateBilling) {
        // Goes along with the other one. An order without a billing address stays without.
        delete changes.billingAddress
        const address =
          changes.shippingAddress ?? (separateBilling === false && values.shippingAddress)
        if (address && order.billingAddress) changes.billingAddress = address
      }
      update.mutate(changes, closeWith(onClose, t('Đã lưu thay đổi.')))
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
      title={t('Sửa liên hệ, địa chỉ và ghi chú')}
      submitLabel={t('Lưu')}
      wide
      pending={update.isPending}
      error={update.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">
        {t('Chỉ áp dụng cho đơn này. Giá không đổi.')}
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
          label={t('Số điện thoại')}
          type="tel"
          autoComplete="off"
          error={errors.phone?.message}
          {...register('phone')}
        />
        <FormSelectField
          label={t('Ngôn ngữ của khách')}
          hint={t('Dùng cho email và trang thanh toán của đơn này.')}
          options={languageOptions}
          control={control}
          name="language"
          error={errors.language?.message}
        />
      </div>
      {order.shippingAddress && (
        <fieldset className="grid min-w-0 gap-3">
          <legend className="mb-2 text-sm font-medium">{t('Địa chỉ giao hàng')}</legend>
          <AddressFields
            register={(field) => register(`shippingAddress.${field}`)}
            errors={errors.shippingAddress}
            value={shippingAddress}
            onChange={(fields) => setAddress('shippingAddress', fields)}
          />
        </fieldset>
      )}
      <FormCheckboxField
        label={t('Địa chỉ thanh toán khác')}
        control={control}
        name="separateBilling"
      />
      {separateBilling && (
        <fieldset className="grid min-w-0 gap-3">
          <legend className="mb-2 text-sm font-medium">{t('Địa chỉ thanh toán')}</legend>
          <AddressFields
            register={(field) => register(`billingAddress.${field}`)}
            errors={errors.billingAddress}
            value={billingAddress}
            onChange={(fields) => setAddress('billingAddress', fields)}
          />
        </fieldset>
      )}
      <TextareaField
        label={t('Ghi chú')}
        rows={3}
        error={errors.note?.message}
        {...register('note')}
      />
    </FormDialog>
  )
}
