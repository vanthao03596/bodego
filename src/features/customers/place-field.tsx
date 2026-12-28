import type { ComponentProps } from 'react'

import { SuggestField } from '../../components/suggest-field'
import { findState, partLabel, statesOf, suggestStates } from './address'
import { useUnits } from './use-units'
import { findCity, suggestCities } from './vietnam'

type PlaceFieldProps = { country: string } & Omit<
  ComponentProps<typeof SuggestField>,
  'suggestions' | 'label'
>

/**
 * The part of a country that delivery and reports go by: the province in Vietnam, elsewhere the state,
 * or the city where addresses have no state. Leaving the field spells a known one in full: "TP.HCM" is
 * "Hồ Chí Minh", and "ca" is "California (CA)".
 */
export function PlaceField({ country, value, onValueChange, onBlur, ...props }: PlaceFieldProps) {
  const units = useUnits()
  const inVietnam = country === 'VN'
  const suggestions = inVietnam
    ? suggestCities(units, value)
    : suggestStates(country, value).map(({ label }) => ({ value: label }))
  return (
    <SuggestField
      label={partLabel(country, !inVietnam && statesOf(country).length > 0 ? 'state' : 'city')}
      value={value}
      onValueChange={onValueChange}
      suggestions={suggestions}
      onBlur={() => {
        const known = inVietnam ? findCity(units, value) : findState(country, value)?.label
        if (known && known !== value) onValueChange(known)
        onBlur?.()
      }}
      {...props}
    />
  )
}
