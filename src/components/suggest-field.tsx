import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from '@ui-sdk/react/autocomplete'
import type { Ref } from 'react'

import { LabelledField } from './form-fields'
import type { FieldProps } from './form-fields'

interface SuggestFieldProps extends FieldProps {
  value: string
  onValueChange: (value: string) => void
  /** What fits the text, best first. */
  suggestions: ReadonlyArray<{ value: string; detail?: string }>
  placeholder?: string
  name?: string
  ref?: Ref<HTMLInputElement>
  onBlur?: () => void
}

/** A text field that suggests how to finish. Any other text is fine too. */
export function SuggestField({
  value,
  onValueChange,
  suggestions,
  placeholder,
  name,
  ref,
  onBlur,
  ...field
}: SuggestFieldProps) {
  return (
    <LabelledField {...field}>
      <Autocomplete
        value={value}
        onValueChange={onValueChange}
        filter={false}
        autoHighlight
        openOnFocus
        name={name}
      >
        <AutocompleteInput ref={ref} onBlur={onBlur} placeholder={placeholder} />
        {suggestions.length > 0 && (
          <AutocompleteContent>
            <AutocompleteList>
              {suggestions.map((suggestion) => (
                <AutocompleteItem key={suggestion.value} value={suggestion.value}>
                  <span className="min-w-0 flex-1 truncate">{suggestion.value}</span>
                  {suggestion.detail && (
                    <span className="truncate text-xs text-(--ui-muted-foreground)">
                      {suggestion.detail}
                    </span>
                  )}
                </AutocompleteItem>
              ))}
            </AutocompleteList>
          </AutocompleteContent>
        )}
      </Autocomplete>
    </LabelledField>
  )
}
