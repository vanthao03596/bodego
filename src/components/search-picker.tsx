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
import { useDeferredValue, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { cn, errorMessage } from '../lib/utils'
import { CloseIcon } from './icons'
import { CreateDialog, CreateOption } from './quick-create'
import type { QuickCreate } from './quick-create'

export interface PickerOption {
  key: string
  label: string
  detail?: string
  /** Shown before the label, which says it all without it. */
  picture?: ReactNode
}

interface SearchPickerProps<TData, T, TKey extends QueryKey, TNew> {
  label: string
  placeholder: string
  /** The search as a query, for the text typed so far. */
  query: (q: string) => UseQueryOptions<TData, Error, TData, TKey>
  items: (data: TData) => ReadonlyArray<T>
  option: (item: T) => PickerOption
  /** Keys that are chosen already; they're left out. */
  exclude?: ReadonlyArray<string>
  onPick: (item: T) => void
  /** Offers to make what the search didn't find, and to pick it once it's saved. */
  create?: QuickCreate<TNew> & {
    onPick: (item: TNew) => void
    /** Whether a result is what was typed, chosen already or not, so there's nothing to make. */
    exists?: (item: T, q: string) => boolean
  }
  error?: string
}

/** Finds records by typing and hands over the one that's chosen. It keeps no value itself. */
export function SearchPicker<TData, T, TKey extends QueryKey, TNew = never>({
  label,
  placeholder,
  query,
  items,
  option,
  exclude = [],
  onPick,
  create,
  error,
}: SearchPickerProps<TData, T, TKey, TNew>) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState<string | null>(null)
  const returning = useRef(false)
  const q = useDeferredValue(text.trim())
  const search = useQuery({ ...query(q), enabled: open, placeholderData: keepPreviousData })
  const all = (search.data === undefined ? [] : items(search.data)).map((item) => {
    const { key, label: name, detail, picture } = option(item)
    // Only the same name with the same detail counts as the same thing: a product
    // must not stop a collection with its name, nor one customer a namesake.
    return { item, key, name, detail, picture, text: detail ? `${name}, ${detail}` : name }
  })
  const found = all.filter(({ key }) => !exclude.includes(key))
  // Not before the answer to what's typed now: it may exist after all.
  const settled = search.isSuccess && !search.isPlaceholderData && q === text.trim()
  const canCreate = settled && !all.some(({ item }) => create?.exists?.(item, q))

  return (
    <Field invalid={error !== undefined}>
      <FieldLabel>{label}</FieldLabel>
      <Combobox
        items={found.map(({ key, text: value }) => ({ value: key, label: value }))}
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
        <ComboboxInput
          placeholder={placeholder}
          onFocus={() => {
            // The dialog gives the focus back, which is no reason to search again.
            if (!returning.current) setOpen(true)
            returning.current = false
          }}
        />
        <ComboboxContent>
          <ComboboxEmpty>
            {search.error
              ? errorMessage(search.error)
              : search.isPending
                ? 'Đang tìm'
                : 'Không tìm thấy'}
          </ComboboxEmpty>
          <ComboboxList>
            {found.map(({ key, name, detail, picture, text: itemText }) => (
              <ComboboxItem
                key={key}
                value={key}
                label={itemText}
                className={cn('justify-between gap-3', picture !== undefined && 'h-auto py-1')}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {picture}
                  <span className="min-w-0 truncate">{name}</span>
                </span>
                {detail && (
                  <span className="shrink-0 text-xs text-(--ui-muted-foreground)">{detail}</span>
                )}
              </ComboboxItem>
            ))}
            {create && canCreate && <CreateOption noun={create.noun} onCreate={setCreating} />}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {error !== undefined && <FieldError match>{error}</FieldError>}
      {create && creating !== null && (
        <CreateDialog
          create={create}
          text={creating}
          onClose={() => {
            returning.current = true
            setCreating(null)
          }}
          onSaved={create.onPick}
        />
      )}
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
