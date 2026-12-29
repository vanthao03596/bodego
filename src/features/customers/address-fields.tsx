import { useState } from 'react'
import type { FieldErrors, UseFormRegisterReturn } from 'react-hook-form'

import { Button } from '../../components/button'
import { SelectField, TextField } from '../../components/form-fields'
import { SuggestField } from '../../components/suggest-field'
import { loadPhoneNumbers } from '../../lib/phone'
import { countryOptions, partLabel, placeParts, statesOf } from './address'
import type { Part } from './address'
import type { AddressForm } from './model'
import { nameFields } from './name-fields'
import { PasteDialog } from './paste-dialog'
import { PlaceField } from './place-field'
import { useUnits } from './use-units'
import { suggestWards } from './vietnam'
import { m } from '../../lib/text'

/** The fields of an address, inside any form that has one. The country decides which there are. */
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
  const { country } = value
  const inVietnam = country === 'VN'
  const field = (name: keyof AddressForm, label: string, className?: string) => (
    <TextField
      key={name}
      label={label}
      autoComplete="off"
      className={className}
      error={errors?.[name]?.message}
      {...register(name)}
    />
  )
  const wards = inVietnam ? suggestWards(units, value.city, value.ward) : []
  const place = (part: Part) =>
    part === (inVietnam ? 'city' : 'state') && (inVietnam || statesOf(country).length > 0) ? (
      <PlaceField
        key={part}
        country={country}
        value={value[part]}
        onValueChange={(text) => onChange({ [part]: text })}
        error={errors?.[part]?.message}
      />
    ) : (
      field(part, partLabel(country, part))
    )
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {inVietnam && (
        <Button className="justify-self-start sm:col-span-2" onClick={() => setPasting(true)}>
          {m.customers_paste_from_message()}
        </Button>
      )}
      {nameFields(country).map(({ part, label }) => field(`${part}_name`, label))}
      {field('address1', partLabel(country, 'address1'), 'sm:col-span-2')}
      {inVietnam ? (
        <>
          {place('city')}
          <SuggestField
            label={m.customers_ward()}
            value={value.ward}
            onValueChange={(text) => {
              // Before there's a province, a suggestion names both.
              const picked = wards.find((suggestion) => suggestion.value === text)
              onChange(picked ? { ward: picked.ward, city: picked.city } : { ward: text })
            }}
            suggestions={wards}
            error={errors?.ward?.message}
          />
        </>
      ) : (
        <>
          {field('address2', partLabel(country, 'address2'), 'sm:col-span-2')}
          {placeParts(country).map(place)}
        </>
      )}
      {field('phone', m.customers_phone_number_for_delivery())}
      <SelectField
        label={m.country()}
        options={countryOptions()}
        value={country}
        onValueChange={(next) => {
          if (next !== 'VN') void loadPhoneNumbers()
          onChange({ country: next, ...leftBehind(country, next) })
        }}
        error={errors?.country?.message}
      />
      {pasting && <PasteDialog units={units} onFill={onChange} onClose={() => setPasting(false)} />}
    </div>
  )
}

/** What makes no sense any more in another country. A city there is one only if both have them. */
function leftBehind(from: string, to: string): Partial<AddressForm> {
  const keepsCity = from !== 'VN' && to !== 'VN' && placeParts(to).includes('city')
  return { ward: '', state: '', postcode: '', ...(!keepsCity && { city: '' }) }
}
