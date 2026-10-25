import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'

import { cn } from '../lib/utils'
import { CloseIcon, SearchIcon } from './icons'
import { inputStyles } from './styles'

interface SearchInputProps {
  label: string
  placeholder?: string
  /** The committed value, read from the URL. */
  value: string
  /** Called with the trimmed text once typing pauses (or on Enter). */
  onSearch: (value: string) => void
  className?: string
}

/**
 * A text box whose source of truth is the URL. Keystrokes stay local until
 * typing pauses, then `onSearch` writes them to the URL in one navigation.
 */
export function SearchInput({ label, placeholder, value, onSearch, className }: SearchInputProps) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(value)
  const commit = useEffectEvent((next: string) => onSearch(next))

  // Follow URL changes made elsewhere (back button, "Clear filters"), but never
  // overwrite what the user is in the middle of typing.
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setDraft(value)
  }, [value])

  useEffect(() => {
    const next = draft.trim()
    if (next === value) return
    const timer = setTimeout(() => commit(next), 300)
    return () => clearTimeout(timer)
  }, [draft, value])

  return (
    <form
      role="search"
      className={cn('flex flex-col gap-1', className)}
      onSubmit={(event) => {
        event.preventDefault()
        onSearch(draft.trim())
      }}
    >
      <label htmlFor={id} className="text-xs font-medium text-gray-600 dark:text-gray-400">
        {label}
      </label>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-gray-400" />
        <input
          ref={inputRef}
          id={id}
          type="search"
          value={draft}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && draft) {
              event.preventDefault()
              setDraft('')
            }
          }}
          className={cn(inputStyles, 'w-full pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden')}
        />
        {draft && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setDraft('')
              inputRef.current?.focus()
            }}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            <CloseIcon className="size-3.5" />
          </button>
        )}
      </div>
    </form>
  )
}
