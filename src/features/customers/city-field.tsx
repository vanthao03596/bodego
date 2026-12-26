import type { ComponentProps } from 'react'

import { SuggestField } from '../../components/suggest-field'
import { useUnits } from './use-units'
import { findCity, suggestCities } from './vietnam'

/** A province or city. Leaving the field spells a known one in full: "TP.HCM" is "Hồ Chí Minh". */
export function CityField({
  country,
  value,
  onValueChange,
  onBlur,
  ...props
}: { country: string } & Omit<ComponentProps<typeof SuggestField>, 'suggestions' | 'label'>) {
  const units = useUnits()
  const here = country.trim().toUpperCase() === 'VN'
  return (
    <SuggestField
      label="Tỉnh, thành phố"
      value={value}
      onValueChange={onValueChange}
      suggestions={here ? suggestCities(units, value) : []}
      onBlur={() => {
        const city = here && findCity(units, value)
        if (city && city !== value) onValueChange(city)
        onBlur?.()
      }}
      {...props}
    />
  )
}
