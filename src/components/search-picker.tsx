import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { QueryKey, UseQueryOptions } from '@tanstack/react-query'
import { useDeferredValue, useId, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

import { cn, errorMessage } from '../lib/utils'
import { CloseIcon } from './icons'
import { inputStyles } from './styles'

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

/*
 * The ARIA combobox pattern: the focus stays in the input, which handles the keys
 * for the list below it. No native element does that with results from a server.
 */
/* oxlint-disable jsx-a11y/no-noninteractive-element-to-interactive-role */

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
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const q = useDeferredValue(text.trim())
  const search = useQuery({ ...query(q), enabled: open, placeholderData: keepPreviousData })
  const found = (search.data === undefined ? [] : items(search.data))
    .map((item) => ({ item, ...option(item) }))
    .filter(({ key }) => !exclude.includes(key))
  const index = Math.min(active, found.length - 1)

  const pick = (item: T) => {
    onPick(item)
    setText('')
    setActive(0)
    setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive(found.length ? (index + step + found.length) % found.length : 0)
    } else if (event.key === 'Enter') {
      event.preventDefault() // Never submits the form around it.
      if (open && found[index]) pick(found[index].item)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault() // Closes this list, not a dialog around it.
      setOpen(false)
    }
  }

  return (
    <div className="relative flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-gray-600 dark:text-gray-400">
        {label}
      </label>
      <input
        id={id}
        role="combobox"
        autoComplete="off"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && found[index] ? `${id}-${index}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        placeholder={placeholder}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className={cn(inputStyles, 'aria-invalid:border-red-500')}
      />
      {error && (
        <p id={`${id}-error`} className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={label}
        hidden={!open}
        className="absolute top-full z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-gray-200 bg-white py-1 text-sm shadow-lg dark:border-gray-700 dark:bg-gray-900"
      >
        {found.map(({ key, label: name, detail, item }, position) => (
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- the input handles the keys
          <li
            key={key}
            id={`${id}-${position}`}
            role="option"
            aria-selected={position === index}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(item)}
            onMouseEnter={() => setActive(position)}
            className={cn(
              'flex cursor-pointer items-baseline justify-between gap-3 px-3 py-1.5',
              position === index && 'bg-gray-100 dark:bg-gray-800',
            )}
          >
            <span className="min-w-0 truncate">{name}</span>
            {detail && (
              <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{detail}</span>
            )}
          </li>
        ))}
        {found.length === 0 && (
          <li
            role="option"
            aria-selected={false}
            aria-disabled
            className="px-3 py-1.5 text-gray-500 dark:text-gray-400"
          >
            {search.error
              ? errorMessage(search.error)
              : search.isPending
                ? 'Searching'
                : 'Nothing found'}
          </li>
        )}
      </ul>
    </div>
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
            <button
              type="button"
              aria-label={`Remove ${label}`}
              onClick={() => onRemove(item)}
              className="rounded p-0.5 text-gray-500 hover:text-gray-900 dark:hover:text-gray-100"
            >
              <CloseIcon className="size-3.5" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
