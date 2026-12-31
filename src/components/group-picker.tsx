import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
} from '@ui-sdk/react/combobox'
import { useRef } from 'react'

import { m } from '../lib/text'
import { errorMessage } from '../lib/utils'
import { LabelledField } from './form-fields'
import type { FieldProps } from './form-fields'

export interface GroupOption {
  key: string
  label: string
  /** What else to know about it, such as that it's hidden. */
  note?: string
}

/** Finds one thing by typing, among groups of them that the caller searches. */
export function GroupPicker<T extends GroupOption>({
  value,
  onValueChange,
  groups,
  onSearch,
  failed,
  pending,
  placeholder,
  disabled,
  ...field
}: FieldProps & {
  value: GroupOption
  onValueChange: (option: T) => void
  groups: ReadonlyArray<{ label?: string; items: ReadonlyArray<T> }>
  /** Gets what is typed: nothing when the list opens, and null once it's closed again. */
  onSearch: (text: string | null) => void
  failed: Error | null
  pending: boolean
  placeholder: string
  disabled: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const all = groups.flatMap(({ items }) => items)
  return (
    <LabelledField {...field}>
      <Combobox
        value={value.key}
        onValueChange={(key) => {
          const found = all.find((one) => one.key === key)
          if (found) onValueChange(found)
        }}
        itemToLabel={(key) =>
          (key === value.key ? value : all.find((one) => one.key === key))?.label ?? ''
        }
        filter={false}
        status={failed ? 'error' : pending ? 'loading' : 'idle'}
        autoHighlight="always"
        onQueryChange={(typed, { reason }) => {
          if (reason === 'input-change') onSearch(typed)
        }}
        onOpenChange={(open, { reason }) => {
          if (!open) onSearch(null)
          else if (reason !== 'input-change') {
            onSearch('')
            // What is typed now takes the place of what was chosen, instead of going after it.
            input.current?.select()
          }
        }}
        disabled={disabled}
      >
        <div className="relative items-center">
          <ComboboxInput ref={input} placeholder={placeholder} className="pr-9" />
          <ComboboxTrigger aria-label={m.open_list()} />
        </div>
        <ComboboxContent className="max-h-[min(22rem,var(--available-height))]">
          <ComboboxEmpty>
            {failed ? errorMessage(failed) : pending ? m.searching() : m.nothing_found()}
          </ComboboxEmpty>
          <ComboboxList>
            {groups.map(({ label, items }) => {
              const rows = items.map((item) => (
                <ComboboxItem key={item.key} value={item.key} label={item.label}>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.note && (
                    <span className="shrink-0 text-xs text-muted-foreground">{item.note}</span>
                  )}
                  <ComboboxItemIndicator />
                </ComboboxItem>
              ))
              if (label === undefined || items.length === 0) return rows
              return (
                <ComboboxGroup key={label}>
                  <ComboboxGroupLabel className="px-2 pt-2.5 pb-1 text-xs font-medium text-muted-foreground">
                    {label}
                  </ComboboxGroupLabel>
                  {rows}
                </ComboboxGroup>
              )
            })}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </LabelledField>
  )
}
