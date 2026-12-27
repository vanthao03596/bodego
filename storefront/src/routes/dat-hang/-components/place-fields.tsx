import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
} from '@ui-sdk/react/combobox'
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { useEffect, useState } from 'react'

import { loadUnits, plain } from '../../../lib/places'
import type { Units } from '../../../lib/places'

interface PlaceFieldsProps {
  city: string
  ward: string
  cityError?: string
  wardError?: string
  onChange: (change: { city?: string; ward?: string }) => void
}

/** The province and the ward, from the list since July 2025. Typing without accents finds them too. */
export function PlaceFields({ city, ward, cityError, wardError, onChange }: PlaceFieldsProps) {
  const [units, setUnits] = useState<Units>({})
  useEffect(() => {
    let gone = false
    void loadUnits().then((all) => {
      if (!gone) setUnits(all)
    })
    return () => {
      gone = true
    }
  }, [])
  return (
    <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-3">
      <PlaceField
        name="city"
        label="Tỉnh, thành phố"
        value={city}
        options={Object.keys(units)}
        error={cityError}
        // The ward belongs to the old province.
        onChange={(value) => {
          if (value !== city) onChange({ city: value, ward: '' })
        }}
      />
      <PlaceField
        key={city}
        name="ward"
        label="Phường, xã"
        value={ward}
        options={units[city] ?? []}
        error={wardError}
        waiting={city === '' ? 'Chọn tỉnh, thành phố trước.' : undefined}
        onChange={(value) => onChange({ ward: value })}
      />
    </div>
  )
}

function PlaceField({
  name,
  label,
  value,
  options,
  error,
  waiting,
  onChange,
}: {
  name: string
  label: string
  value: string
  options: ReadonlyArray<string>
  error?: string
  waiting?: string
  onChange: (value: string) => void
}) {
  return (
    <Field invalid={error !== undefined} data-name={name}>
      <FieldLabel>{label}</FieldLabel>
      <Combobox
        value={value || null}
        itemToLabel={(item: string) => item}
        onValueChange={(next) => onChange(next ?? '')}
        autoHighlight
      >
        <ComboboxInput placeholder="Gõ để tìm" autoComplete="off" />
        <ComboboxContent>
          <ComboboxEmpty>{waiting ?? 'Không tìm thấy.'}</ComboboxEmpty>
          <ComboboxList>
            {options.map((option) => (
              <ComboboxItem key={option} value={option} label={option} keywords={[plain(option)]}>
                {option}
                <ComboboxItemIndicator />
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FieldError match>{error}</FieldError>
    </Field>
  )
}
