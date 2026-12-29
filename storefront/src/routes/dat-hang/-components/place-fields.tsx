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
import { useCallback, useEffect, useState } from 'react'

import { loadUnits, plain } from '../../../lib/places'
import type { Units } from '../../../lib/places'
import { m } from '../../../paraglide/messages'

interface PlaceFieldsProps {
  city: string
  ward: string
  cityError?: string
  wardError?: string
  onChange: (change: { city?: string; ward?: string }) => void
}

/** The province and the ward, from the list since July 2025. Typing without accents finds them too. */
export function PlaceFields({ city, ward, cityError, wardError, onChange }: PlaceFieldsProps) {
  const [units, setUnits] = useState<Units | 'loading' | 'failed'>('loading')
  const load = useCallback(() => {
    loadUnits().then(setUnits, () => setUnits('failed'))
  }, [])
  useEffect(load, [load])
  const retry = () => {
    if (units !== 'failed') return
    setUnits('loading')
    load()
  }
  const known = typeof units === 'string' ? {} : units
  const waiting =
    units === 'loading'
      ? m.address_loading()
      : units === 'failed'
        ? m.address_not_loaded()
        : undefined
  return (
    // Whoever goes on typing may have a connection again.
    <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-3" onFocus={retry} onInput={retry}>
      <PlaceField
        name="city"
        label={m.address_province()}
        value={city}
        options={Object.keys(known)}
        error={cityError}
        waiting={waiting}
        // The ward belongs to the old province.
        onChange={(value) => {
          if (value !== city) onChange({ city: value, ward: '' })
        }}
      />
      <PlaceField
        key={city}
        name="ward"
        label={m.address_ward()}
        value={ward}
        options={known[city] ?? []}
        error={wardError}
        waiting={city === '' ? m.address_province_first() : waiting}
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
        <ComboboxInput placeholder={m.address_type_to_find()} autoComplete="off" />
        <ComboboxContent>
          <ComboboxEmpty>{waiting ?? m.address_not_found()}</ComboboxEmpty>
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
