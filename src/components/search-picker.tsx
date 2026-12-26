import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { QueryKey, UseQueryOptions } from '@tanstack/react-query'
import { Button } from '@ui-sdk/react/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@ui-sdk/react/combobox'
import { Field, FieldError, FieldLabel } from '@ui-sdk/react/field'
import { useDeferredValue, useState } from 'react'
import type { ReactNode } from 'react'

import { errorMessage } from '../lib/utils'
import { CloseIcon } from './icons'

export interface PickerOption {
  key: string
  label: string
  detail?: string
}

interface SearchPickerProps<TData, T, TKey extends QueryKey> {
  label: string
  placeholder: string
  /** The search as a query, for the text typed so far. */
  query: (q: string) => UseQueryOptions<TData, Error, TData, TKey>
  items: (data: TData) => ReadonlyArray<T>
  option: (item: T) => PickerOption
  /** Keys that are chosen already; they're left out. */
  exclude?: ReadonlyArray<string>
  onPick: (item: T) => void
  error?: string
}

/** Finds records by typing and hands over the one that's chosen. It keeps no value itself. */
export function SearchPicker<TData, T, TKey extends QueryKey>({
  label,
  placeholder,
  query,
  items,
  option,
  exclude = [],
  onPick,
  error,
}: SearchPickerProps<TData, T, TKey>) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const q = useDeferredValue(text.trim())
  const search = useQuery({ ...query(q), enabled: open, placeholderData: keepPreviousData })
  const found = (search.data === undefined ? [] : items(search.data))
    .map((item) => ({ item, ...option(item) }))
    .filter(({ key }) => !exclude.includes(key))

  return (
    <Field invalid={error !== undefined}>
      <FieldLabel>{label}</FieldLabel>
      <Combobox
        items={found.map(({ key, label: name }) => ({ value: key, label: name }))}
        filter={false}
        status={search.isError ? 'error' : search.isPending ? 'loading' : 'idle'}
        autoHighlight="always"
        value={null}
        onValueChange={(key, details) => {
          details.cancel()
          const chosen = found.find((one) => one.key === key)
          if (!chosen) return
          setText('')
          setOpen(false)
          onPick(chosen.item)
        }}
        query={text}
        onQueryChange={(next) => setText(next)}
        open={open}
        onOpenChange={setOpen}
      >
        <ComboboxInput placeholder={placeholder} onFocus={() => setOpen(true)} />
        <ComboboxContent>
          <ComboboxEmpty>
            {search.error
              ? errorMessage(search.error)
              : search.isPending
                ? 'Đang tìm'
                : 'Không tìm thấy'}
          </ComboboxEmpty>
          <ComboboxList>
            {found.map(({ key, label: name, detail }) => (
              <ComboboxItem key={key} value={key} label={name} className="justify-between gap-3">
                <span className="min-w-0 truncate">{name}</span>
                {detail && (
                  <span className="shrink-0 text-xs text-(--ui-muted-foreground)">{detail}</span>
                )}
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {error !== undefined && <FieldError match>{error}</FieldError>}
    </Field>
  )
}

/** What was chosen with a `SearchPicker`, each with a button to take it out again. */
export function PickedList<T>({
  items,
  option,
  onRemove,
  empty,
}: {
  items: ReadonlyArray<T>
  option: (item: T) => { key: string; label: string }
  onRemove: (item: T) => void
  empty?: ReactNode
}) {
  if (items.length === 0) {
    return empty ? <p className="text-sm text-gray-500 dark:text-gray-400">{empty}</p> : null
  }
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((item) => {
        const { key, label } = option(item)
        return (
          <li
            key={key}
            className="inline-flex max-w-full items-center gap-1 rounded-md bg-gray-100 py-1 pr-1 pl-2.5 text-sm dark:bg-gray-800"
          >
            <span className="truncate">{label}</span>
            <Button
              data-variant="ghost"
              aria-label={`Bỏ ${label}`}
              onClick={() => onRemove(item)}
              className="size-6 pointer-coarse:size-11"
            >
              <CloseIcon className="size-3.5" />
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
