import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from '@ui-sdk/react/autocomplete'
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field'

import { findState } from '../../../lib/address'
import type { AddressField, Part } from '../../../lib/address'
import { plain } from '../../../lib/places'
import { m } from '../../../paraglide/messages'
import { Optional, TextField } from './text-field'

interface AddressFieldsProps {
  fields: ReadonlyArray<AddressField>
  /** What the checkout knows about a field. */
  typedIn: (name: Part) => {
    name: string
    value: string
    error?: string
    onChange: (event: { target: { value: string } }) => void
    onBlur: () => void
  }
  onState: (state: string) => void
}

const longest: Record<Part, number> = {
  address1: 300,
  address2: 100,
  ward: 100,
  city: 100,
  state: 100,
  postcode: 20,
}

/** An address in any country but Vietnam, with its parts in the order people there write them. */
export function AddressFields({ fields, typedIn, onState }: AddressFieldsProps) {
  return (
    <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-x-3">
      {fields.map((field) => {
        const { name, label, optional } = field
        const className = field.narrow ? undefined : 'sm:col-span-2'
        const state = typedIn(name)
        return field.options.length > 0 ? (
          <StateField
            key={name}
            field={field}
            className={className}
            {...state}
            onChange={onState}
          />
        ) : (
          <TextField
            key={name}
            {...state}
            label={label}
            optional={optional}
            className={className}
            autoComplete={field.autoComplete}
            inputMode={field.digits ? 'numeric' : undefined}
            maxLength={longest[name]}
          />
        )
      })}
    </div>
  )
}

/** Text with suggestions and no list to choose from only, so that browsers can fill it in. */
function StateField({
  field: { name, label, optional, options, autoComplete },
  className,
  value,
  error,
  onChange,
  onBlur,
}: {
  field: AddressField
  className?: string
  value: string
  error?: string
  onChange: (state: string) => void
  onBlur: () => void
}) {
  return (
    <Field invalid={error !== undefined} data-name={name} className={className}>
      <FieldLabel>
        {label} {optional && <Optional />}
      </FieldLabel>
      <Autocomplete value={value} onValueChange={onChange} autoHighlight>
        <AutocompleteInput
          placeholder={m.address_type_to_find()}
          autoComplete={autoComplete}
          maxLength={100}
          onBlur={() => {
            const found = findState(options, value)
            if (found && found.label !== value) onChange(found.label)
            onBlur()
          }}
        />
        <AutocompleteContent>
          <AutocompleteEmpty>{m.address_not_found()}</AutocompleteEmpty>
          <AutocompleteList>
            {options.map((option) => (
              <AutocompleteItem
                key={option.value}
                value={option.label}
                label={option.label}
                keywords={[plain(option.label)]}
              >
                {option.label}
              </AutocompleteItem>
            ))}
          </AutocompleteList>
        </AutocompleteContent>
      </Autocomplete>
      <FieldError match>{error}</FieldError>
    </Field>
  )
}
