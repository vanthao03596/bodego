import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxClear,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from '@ui-sdk/react/combobox'
import { useState } from 'react'
import type { Ref } from 'react'
import { useController } from 'react-hook-form'
import type { FieldPathByValue, FieldValues } from 'react-hook-form'

import { LabelledField } from './form-fields'
import type { FormFieldProps } from './form-fields'
import { CloseIcon } from './icons'
import { CreateDialog, CreateOption } from './quick-create'
import type { QuickCreate } from './quick-create'
import { m } from '../lib/text'
import type { Noun } from '../lib/text'

interface RecordPickerProps {
  label: string
  options: ReadonlyArray<{ id: number; name: string }>
  value: number | null
  onValueChange: (id: number | null) => void
  /** Shown while nothing is chosen, and says what that means, e.g. "Không có". */
  emptyLabel: string
  create?: QuickCreate<{ id: number }>
  /** Like `create`, for something that is only a name, so there's no dialog. */
  add?: { noun: Noun; onAdd: (name: string) => void }
  error?: string
  hint?: string
  className?: string
  name?: string
  ref?: Ref<HTMLInputElement>
  onBlur?: () => void
  disabled?: boolean
}

/** A `RecordField` to search in, that can also make the record that's missing. */
export function RecordPicker({
  label,
  options,
  value,
  onValueChange,
  emptyLabel,
  create,
  add,
  error,
  hint,
  className,
  name,
  ref,
  onBlur,
  disabled,
}: RecordPickerProps) {
  const [creating, setCreating] = useState<string | null>(null)
  const nameOf = (id: string) => options.find((option) => String(option.id) === id)?.name ?? ''

  return (
    <LabelledField label={label} error={error} hint={hint} className={className}>
      <Combobox
        value={value === null ? null : String(value)}
        onValueChange={(id) => onValueChange(id === null ? null : Number(id))}
        itemToLabel={nameOf}
        autoHighlight="always"
        name={name}
        disabled={disabled}
      >
        <div className="relative items-center">
          <ComboboxInput ref={ref} onBlur={onBlur} placeholder={emptyLabel} className="pr-16" />
          <ComboboxTrigger aria-label={m.open_list()} />
          <ComboboxClear
            aria-label={m.clear()}
            data-variant="ghost"
            className="absolute right-8 size-6"
          >
            <CloseIcon className="size-3.5" />
          </ComboboxClear>
        </div>
        <ComboboxContent>
          <ComboboxEmpty>{m.nothing_found()}</ComboboxEmpty>
          <ComboboxList>
            {options.map((option) => (
              <ComboboxItem key={option.id} value={String(option.id)} label={option.name}>
                {option.name}
                <ComboboxItemIndicator />
              </ComboboxItem>
            ))}
            {create && <CreateOption noun={create.noun} onCreate={setCreating} />}
            {add && <CreateOption noun={add.noun} onCreate={add.onAdd} />}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {create && creating !== null && (
        <CreateDialog
          create={create}
          text={creating}
          onClose={() => setCreating(null)}
          onSaved={({ id }) => onValueChange(id)}
        />
      )}
    </LabelledField>
  )
}

interface RecordsPickerProps extends Pick<
  RecordPickerProps,
  'label' | 'options' | 'emptyLabel' | 'add' | 'disabled'
> {
  value: ReadonlyArray<number>
  onValueChange: (ids: Array<number>) => void
}

/** A `RecordPicker` for any number of them. */
export function RecordsPicker({
  label,
  options,
  value,
  onValueChange,
  emptyLabel,
  add,
  disabled,
}: RecordsPickerProps) {
  const nameOf = (id: string) => options.find((option) => String(option.id) === id)?.name ?? ''
  return (
    <LabelledField label={label}>
      <Combobox
        multiple
        value={value.map(String)}
        onValueChange={(ids) => onValueChange(ids.map(Number))}
        itemToLabel={nameOf}
        autoHighlight="always"
        disabled={disabled}
      >
        <ComboboxChips>
          <ComboboxValue>
            {() =>
              value.map((id) => (
                <ComboboxChip key={id} value={String(id)}>
                  {nameOf(String(id))}
                  <ComboboxChipRemove aria-label={m.remove_name({ name: nameOf(String(id)) })}>
                    <CloseIcon className="size-3" />
                  </ComboboxChipRemove>
                </ComboboxChip>
              ))
            }
          </ComboboxValue>
          <ComboboxInput placeholder={value.length === 0 ? emptyLabel : undefined} />
        </ComboboxChips>
        <ComboboxContent>
          <ComboboxEmpty>{m.nothing_found()}</ComboboxEmpty>
          <ComboboxList>
            {options.map((option) => (
              <ComboboxItem key={option.id} value={String(option.id)} label={option.name}>
                {option.name}
                <ComboboxItemIndicator />
              </ComboboxItem>
            ))}
            {add && <CreateOption noun={add.noun} onCreate={add.onAdd} />}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </LabelledField>
  )
}

/** `RecordPicker` for an id that a form keeps as text, with '' for none. */
export function FormRecordPicker<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
>({
  control,
  name,
  ...props
}: FormFieldProps<TValues, TName, TOutput> &
  Pick<
    RecordPickerProps,
    'label' | 'options' | 'emptyLabel' | 'create' | 'error' | 'hint' | 'className'
  >) {
  const { field } = useController({ control, name })
  const { onChange, value, ...rest } = field
  return (
    <RecordPicker
      value={value === '' ? null : Number(value)}
      onValueChange={(id) => onChange(id === null ? '' : String(id))}
      {...rest}
      {...props}
    />
  )
}
