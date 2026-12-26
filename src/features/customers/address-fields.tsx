import type { FieldErrors, UseFormRegisterReturn } from 'react-hook-form'

import { TextField } from '../../components/form-fields'
import type { AddressForm } from './model'

/** The fields of an address, inside any form that has one. */
export function AddressFields({
  register,
  errors,
}: {
  register: (field: keyof AddressForm) => UseFormRegisterReturn
  errors?: FieldErrors<AddressForm>
}) {
  const field = (name: keyof AddressForm, label: string, className?: string) => (
    <TextField
      label={label}
      autoComplete="off"
      className={className}
      error={errors?.[name]?.message}
      {...register(name)}
    />
  )
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {field('first_name', 'First name')}
      {field('last_name', 'Last name')}
      {field('address1', 'Address', 'sm:col-span-2')}
      {field('ward', 'Ward')}
      {field('city', 'City or province')}
      {field('phone', 'Phone for the delivery')}
      {field('country', 'Country code')}
    </div>
  )
}
