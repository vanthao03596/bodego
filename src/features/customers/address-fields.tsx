import { useState } from 'react'
import type { FieldErrors, UseFormRegisterReturn } from 'react-hook-form'

import { Button } from '../../components/button'
import { TextField } from '../../components/form-fields'
import { SuggestField } from '../../components/suggest-field'
import { CityField } from './city-field'
import type { AddressForm } from './model'
import { PasteDialog } from './paste-dialog'
import { useUnits } from './use-units'
import { suggestWards } from './vietnam'

/** The fields of an address, inside any form that has one. */
export function AddressFields({
  register,
  errors,
  value,
  onChange,
}: {
  register: (field: keyof AddressForm) => UseFormRegisterReturn
  errors?: FieldErrors<AddressForm>
  value: AddressForm
  /** Sets the fields that were filled in for the user. */
  onChange: (fields: Partial<AddressForm>) => void
}) {
  const units = useUnits()
  const [pasting, setPasting] = useState(false)
  const field = (name: keyof AddressForm, label: string, className?: string) => (
    <TextField
      label={label}
      autoComplete="off"
      className={className}
      error={errors?.[name]?.message}
      {...register(name)}
    />
  )
  const wards =
    value.country.trim().toUpperCase() === 'VN' ? suggestWards(units, value.city, value.ward) : []
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Button
        size="sm"
        className="justify-self-start sm:col-span-2"
        onClick={() => setPasting(true)}
      >
        Dán từ tin nhắn
      </Button>
      {field('last_name', 'Họ')}
      {field('first_name', 'Tên')}
      {field('address1', 'Địa chỉ', 'sm:col-span-2')}
      <CityField
        country={value.country}
        value={value.city}
        onValueChange={(city) => onChange({ city })}
        error={errors?.city?.message}
      />
      <SuggestField
        label="Phường, xã"
        value={value.ward}
        onValueChange={(text) => {
          // Before there's a province, a suggestion names both.
          const picked = wards.find((suggestion) => suggestion.value === text)
          onChange(picked ? { ward: picked.ward, city: picked.city } : { ward: text })
        }}
        suggestions={wards}
        error={errors?.ward?.message}
      />
      {field('phone', 'Số điện thoại nhận hàng')}
      {field('country', 'Mã quốc gia')}
      {pasting && <PasteDialog units={units} onFill={onChange} onClose={() => setPasting(false)} />}
    </div>
  )
}
